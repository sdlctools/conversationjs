#!/usr/bin/env node
/*
  **The pre-render**: the last step of `npm run build:static` (CVJ-70, docs/design/blog.md; ported from the
  boilerplate's, English alone). Every page of `staticPagePaths()` (`src/staticPages.ts`: the site's pages, the blog,
  and whatever else joins the list) rendered and written into `dist/` as `<path>/index.html`, which a static host
  serves with status 200 at `<path>/`. Its head carries what the layout renders (`src/views/main/DocumentHead.tsx`):
  the title, the description and, with `VITE_SITE_URL`, the canonical URL and the link previews' tags.

    vite build && vite build --ssr src/entry-server.tsx --outDir dist-ssr && node scripts/prerender.mjs

  Read from the environment, both optional:

    VITE_SITE_URL   the site's address (read through the server bundle, as the build baked it): with it, the
                    canonical and og:url / og:image in every page, sitemap.xml and robots.txt
    DEPLOY_TARGET   unset (any static host) | gh (GitHub Pages: .nojekyll, and 404.html as the only fallback)

  - **The template is kept pristine** as `dist/app-shell.html` before the front page overwrites `dist/index.html`:
    it is the fallback for every address no page is written for, `404.html` a copy of it. Never a rendered page.
  - **The blog's old addresses** (`redirectFrom`): a refresh page at each, with the canonical of where it leads.

  A page that fails to render, or renders a part that fell back to the browser, fails the build.
*/
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DIST = resolve('dist');
const SERVER_ENTRY = resolve('dist-ssr/entry-server.js');
const TARGET = process.env.DEPLOY_TARGET ?? '';
if (!['', 'gh'].includes(TARGET)) throw new Error(`prerender: DEPLOY_TARGET must be unset or gh, not "${TARGET}"`);

if (!existsSync(resolve(DIST, 'index.html'))) throw new Error('prerender: no dist/index.html — run vite build first');
if (!existsSync(SERVER_ENTRY)) throw new Error('prerender: no dist-ssr/entry-server.js — run vite build --ssr src/entry-server.tsx --outDir dist-ssr first');

// The pristine template, kept on a second run, which must not take a rendered front page for it.
const shellFile = resolve(DIST, 'app-shell.html');
if (!existsSync(shellFile)) copyFileSync(resolve(DIST, 'index.html'), shellFile);
const template = readFileSync(shellFile, 'utf8');
if (!template.includes('<div id="root"></div>') || !/<title>[^<]*<\/title>/.test(template) || !/<html[^>]*>/.test(template)) {
    throw new Error("prerender: dist/app-shell.html is not the site's template (an <html>, a <title> and an empty #root)");
}

const server = await import(pathToFileURL(SERVER_ENTRY).href);
const { renderPage, staticPagePaths, blogRedirects, pageUrlOf, withTrailingSlash, colorSchemeScript, defaultLanguage, siteRoot, basePath } = server;

const errors = [];
const escapeHtml = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** `dist/<path>/index.html` for an app path. */
const fileFor = (path) => resolve(DIST, `.${withTrailingSlash(path)}`, 'index.html');
const write = (file, text) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
};

/* --- the pages ------------------------------------------------------ */

const schemeScript = colorSchemeScript();
const sitemap = [];
const started = Date.now();
const paths = staticPagePaths();
let written = 0;

for (const path of paths) {
    const shown = withTrailingSlash(path);
    let rendered;
    try {
        rendered = await renderPage(path);
    } catch (error) {
        errors.push(`${shown}: did not render — ${error?.stack ?? error}`);
        continue;
    }
    for (const error of rendered.errors) errors.push(`${shown}: a part fell back to the browser — ${error.split('\n')[0]}`);
    const html = template
        .replace(/<html[^>]*>/, `<html lang="${defaultLanguage}" dir="${rendered.dir}">`)
        .replace(/<title>[^<]*<\/title>/, () => `${rendered.head}\n    ${schemeScript}\n    ${rendered.styles}`)
        .replace('<div id="root"></div>', () => `<div id="root">${rendered.html}</div>`);
    write(fileFor(path), html);
    written += 1;
    if (siteRoot !== undefined && rendered.page.index) sitemap.push({ loc: pageUrlOf(siteRoot, path, defaultLanguage), lastmod: rendered.page.modified });
}

/* --- the fallback and the old addresses ------------------------------ */

// The fallback: the template the app boots from, never a rendered page.
copyFileSync(shellFile, resolve(DIST, '404.html'));
const redirects = blogRedirects();

// A static host has no redirects: a page at the old address that sends the reader on, and tells a crawler where the page is now.
for (const { from, to } of redirects) {
    const here = `${basePath}${withTrailingSlash(to).slice(1)}`;
    const canonical = siteRoot === undefined ? undefined : pageUrlOf(siteRoot, to, defaultLanguage);
    write(
        fileFor(from),
        [
            '<!doctype html>',
            `<html lang="${defaultLanguage}">`,
            '<head>',
            '<meta charset="utf-8">',
            `<title>${escapeHtml(here)}</title>`,
            ...(canonical === undefined ? [] : [`<link rel="canonical" href="${escapeHtml(canonical)}">`]),
            `<meta http-equiv="refresh" content="0; url=${escapeHtml(here)}">`,
            '</head>',
            `<body><a href="${escapeHtml(here)}">${escapeHtml(here)}</a></body>`,
            '</html>',
            '',
        ].join('\n'),
    );
}

/* --- per host -------------------------------------------------------- */

if (TARGET === 'gh') {
    // GitHub Pages: its fallback is 404.html; no Jekyll pass over dist/.
    rmSync(shellFile);
    writeFileSync(resolve(DIST, '.nojekyll'), '');
}

/* --- sitemap and robots (with VITE_SITE_URL) ------------------------- */

if (siteRoot !== undefined) {
    const entry = ({ loc, lastmod }) =>
        ['  <url>', `    <loc>${escapeHtml(loc)}</loc>`, ...(lastmod === undefined ? [] : [`    <lastmod>${lastmod}</lastmod>`]), '  </url>'].join('\n');
    writeFileSync(
        resolve(DIST, 'sitemap.xml'),
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${sitemap.map(entry).join('\n')}\n</urlset>\n`,
    );
    writeFileSync(resolve(DIST, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${siteRoot}sitemap.xml\n`);
}

/* --- the report ------------------------------------------------------ */

const seconds = ((Date.now() - started) / 1000).toFixed(1);
console.log(
    `prerender: ${written} pages for ${TARGET || 'any static host'} in ${seconds} s; ` +
        (siteRoot === undefined ? 'no VITE_SITE_URL — no canonical, no sitemap' : `site ${siteRoot}, sitemap of ${sitemap.length}`),
);
if (errors.length > 0) {
    for (const error of errors) console.error(`prerender: ${error}`);
    console.error(`prerender: ${errors.length} problems — the build fails`);
    process.exit(1);
}
