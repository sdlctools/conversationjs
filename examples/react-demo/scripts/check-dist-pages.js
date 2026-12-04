#!/usr/bin/env node
/**
 * **The static pages, as built**: `npm run check:static-build`, run after `npm run build:static` (CVJ-70,
 * docs/design/blog.md; ported from the boilerplate's, English alone). The pre-render (`scripts/prerender.mjs`)
 * promises of `dist/`, and this holds it to each:
 *
 * 1. **Every page is there** (the list is the server entry's own, `staticPagePaths`) at `<path>/index.html`, which a
 *    static host serves with status 200.
 * 2. **Each says what it is**: one `<title>`, a description, `<html lang dir>`, its content in `#root` with one `h1`,
 *    its styles, the Open Graph basics; with `VITE_SITE_URL`, a canonical URL that is its own page, `og:url`, and an
 *    `og:image` that is a file in `dist/`, a PNG or JPEG of at least 600 × 315; without it, no canonical at all.
 * 3. **The fallback is the template**: `404.html` boots the app from an empty `#root` and says nothing of any page.
 * 4. **With `VITE_SITE_URL`**: the sitemap lists exactly the pages that are their own canonical, and `robots.txt`
 *    names it. Without: neither.
 * 5. **The blog's old addresses** lead on: a refresh page at each.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const SERVER_ENTRY = join(ROOT, 'dist-ssr/entry-server.js');

const fail = (message) => {
    console.error(`check-dist-pages: ${message}`);
    process.exit(1);
};
if (!existsSync(join(DIST, 'index.html')) || !existsSync(SERVER_ENTRY)) fail('no dist/ or dist-ssr/ — run npm run build:static first');

const { staticPagePaths, blogRedirects, defaultLanguage, withTrailingSlash, siteRoot } = await import(pathToFileURL(SERVER_ENTRY).href);
const problems = [];
const attribute = (html, pattern) => pattern.exec(html)?.[1];
const count = (html, pattern) => (html.match(pattern) ?? []).length;
const decode = (text) => text.replace(/&amp;/g, '&');

/** A PNG's or a JPEG's size, from its bytes: `undefined` for anything else. */
const imageSizeOf = (bytes) => {
    if (bytes.length >= 24 && bytes.readUInt32BE(0) === 0x89504e47) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
        let offset = 2;
        while (offset + 9 < bytes.length && bytes[offset] === 0xff) {
            const marker = bytes[offset + 1];
            if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
                return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
            }
            offset += 2 + bytes.readUInt16BE(offset + 2);
        }
    }
    return undefined;
};

// 1 and 2. Every page, saying what it is.
const ownCanonicals = new Set();
let pages = 0;
for (const path of staticPagePaths()) {
    const shown = withTrailingSlash(path);
    const file = join(DIST, `.${shown}`, 'index.html');
    if (!existsSync(file)) {
        problems.push(`${shown}: no index.html`);
        continue;
    }
    pages += 1;
    const html = readFileSync(file, 'utf8');
    const where = (message) => problems.push(`${shown}: ${message}`);
    if (count(html, /<title\b/g) !== 1) where(`${count(html, /<title\b/g)} <title>s, not one`);
    if (!/<meta name="description" content="[^"]+"/.test(html)) where('no description');
    const lang = attribute(html, /<html[^>]*\blang="([^"]*)"/);
    const dir = attribute(html, /<html[^>]*\bdir="([^"]*)"/);
    if (lang !== defaultLanguage || dir !== 'ltr') where(`<html lang="${lang}" dir="${dir}">, not ${defaultLanguage} ltr`);
    const root = /<div id="root">([\s\S]*)<\/div>\s*<script/.exec(html)?.[1] ?? /<div id="root">([\s\S]*)<\/div>\s*<\/body>/.exec(html)?.[1] ?? '';
    if (root.trim() === '') where('an empty #root');
    if (count(root, /<h1\b/g) !== 1) where(`${count(root, /<h1\b/g)} <h1>s in #root, not one`);
    if (!/<style data-emotion=/.test(html)) where('no styles in its head');
    for (const property of ['og:type', 'og:site_name', 'og:title', 'og:description', 'og:locale']) {
        if (!new RegExp(`<meta property="${property}" content="[^"]+"`).test(html)) where(`no ${property}`);
    }
    const canonical = attribute(html, /<link rel="canonical" href="([^"]+)"/);
    if (siteRoot === undefined) {
        if (canonical !== undefined || /property="og:(?:url|image)"/.test(html))
            where('a canonical or an og:url / og:image, with no VITE_SITE_URL to make it of');
        continue;
    }
    if (canonical === undefined) where('no canonical');
    else if (canonical !== `${siteRoot}${shown.slice(1)}`) where(`canonical ${canonical} is not its own page`);
    else ownCanonicals.add(canonical);
    if (attribute(html, /<meta property="og:url" content="([^"]+)"/) !== canonical) where('og:url is not its canonical');
    for (const property of ['og:image', 'og:image:alt']) {
        if (!new RegExp(`<meta property="${property}" content="[^"]+"`).test(html)) where(`no ${property}`);
    }
    const image = attribute(html, /<meta property="og:image" content="([^"]+)"/);
    if (image !== undefined) {
        const local = image.startsWith(siteRoot) ? join(DIST, decode(image.slice(siteRoot.length))) : undefined;
        if (local === undefined || !existsSync(local)) where(`its image ${image} is not a file in dist/`);
        else {
            const size = imageSizeOf(readFileSync(local));
            if (size === undefined) where(`its image ${image} is not a PNG or a JPEG`);
            else if (size.width < 600 || size.height < 315)
                where(`its image ${image} is ${size.width} × ${size.height} — at least 600 × 315 (1200 × 630 is best)`);
        }
    }
}

// 3. The fallback is the template.
const fallback = existsSync(join(DIST, '404.html')) ? readFileSync(join(DIST, '404.html'), 'utf8') : '';
if (!fallback.includes('<div id="root"></div>') || /data-page-head|rel="canonical"/.test(fallback)) {
    problems.push("404.html is not the site's template — an empty #root and no page's head");
}

// 4. The sitemap and robots.txt, with VITE_SITE_URL only.
const hasSitemap = existsSync(join(DIST, 'sitemap.xml'));
if (siteRoot === undefined) {
    if (hasSitemap || existsSync(join(DIST, 'robots.txt'))) problems.push('sitemap.xml or robots.txt written with no VITE_SITE_URL');
} else {
    const sitemap = hasSitemap ? readFileSync(join(DIST, 'sitemap.xml'), 'utf8') : '';
    const listed = new Set([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => decode(match[1])));
    for (const url of ownCanonicals) if (!listed.has(url)) problems.push(`sitemap.xml: no ${url}`);
    for (const url of listed) if (!ownCanonicals.has(url)) problems.push(`sitemap.xml: ${url} is no page's own canonical`);
    const robots = existsSync(join(DIST, 'robots.txt')) ? readFileSync(join(DIST, 'robots.txt'), 'utf8') : '';
    if (!robots.includes(`Sitemap: ${siteRoot}sitemap.xml`)) problems.push('robots.txt names no sitemap');
}

// 5. The blog's old addresses.
const redirects = blogRedirects();
for (const { from, to } of redirects) {
    const file = join(DIST, `.${withTrailingSlash(from)}`, 'index.html');
    const html = existsSync(file) ? readFileSync(file, 'utf8') : '';
    if (!html.includes(`${withTrailingSlash(to).slice(1)}"`) || !/http-equiv="refresh"/.test(html)) problems.push(`${from}: no refresh page leading to ${to}`);
}

if (problems.length > 0) fail(`\n${problems.join('\n')}`);
console.log(
    `check-dist-pages: ${pages} pages, each with its head, its language and its content; 404.html the template; ` +
        `${redirects.length} old blog address(es) leading on; ` +
        (siteRoot === undefined
            ? 'no VITE_SITE_URL — no canonical, no sitemap, as built.'
            : `canonicals on ${siteRoot}, the sitemap's ${ownCanonicals.size} pages and robots.txt.`),
);
