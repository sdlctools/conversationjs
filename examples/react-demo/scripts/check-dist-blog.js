#!/usr/bin/env node
/**
 * **The blog, as built**: `npm run check:blog-build`, run after the site's build (CVJ-70, docs/design/blog.md; ported
 * from the boilerplate's). The blog's manifest (`plugins/blogArticles.ts`) promises three things of a production
 * build, and this holds `dist/` to each:
 *
 * 1. **No draft ships.** For every draft article (its frontmatter says `draft: true`, or its folder's `index.mdx` does),
 *    neither its path nor a phrase of its body is in any file; nor a draft folder's path; nor, among the assets, an
 *    image only drafts have (in a draft folder, or imported or shared by a draft article, and by no published page).
 *    The fixture draft, `writing-an-article/a-draft.mdx`, keeps this from passing on nothing.
 * 2. **No article's body is in the entry chunk**: only the metadata is eager.
 * 3. **One chunk per article**: every published article's phrase is in the chunk named after its file
 *    (`assets/<name>-<hash>.js`).
 *
 * A phrase is the first line of a body's prose, cut where the compiled output would split or escape it. Node runs the
 * shared frontmatter reader as it is (type stripping), so this reads the files exactly as the build does.
 */
import { existsSync, globSync, readFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

import { readArticlesDir } from '../plugins/blogArticles.ts';
import { readArticleFiles, splitFrontmatter } from '../src/lib/articleFrontmatter.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const ARTICLES = join(ROOT, 'src/views/blog/articles');
const IMAGE = /\.(png|jpe?g|gif|svg|webp)$/;

const files = readArticlesDir(join(ROOT, 'src/views/blog/articles'));
const textOf = new Map(files.map((file) => [file.name.replace(/\.mdx$/, ''), file.text]));
const { entries } = readArticleFiles(files);

/**
 * A phrase from a body as the build writes it: the first line of prose (not a heading, an import or export, a
 * component, a fence or a list), cut before its first inline markup, quote or non-ASCII letter: compiled MDX splits a
 * line at its markup, and a minifier escapes the rest. A fenced block's lines count only with `quoted`.
 */
const phraseOf = (file, { quoted = false } = {}) => {
    const { body } = splitFrontmatter(textOf.get(file) ?? '');
    let fenced = false;
    for (const line of body.split('\n').map((text) => text.trim())) {
        if (/^(```|~~~)/.test(line)) fenced = !fenced;
        if ((fenced && !quoted) || line === '' || /^(#|import |export |<|\{|```|~~~|[-*>|]|\d+\.)/.test(line)) continue;
        const phrase = line.split(/[`*_[\]<>{}"'\\]|[^\x20-\x7e]/)[0].trim();
        if (phrase.length >= 16) return phrase.slice(0, 48);
    }
    return undefined;
};

const fail = (message) => {
    console.error(`check-dist-blog: ${message}`);
    process.exit(1);
};

if (!existsSync(DIST)) fail('there is no dist/ — build the site first');
const built = globSync('**/*', { cwd: DIST, withFileTypes: true })
    .filter((entry) => entry.isFile() && !/\.(png|jpe?g|gif|svg|woff2?|ttf|wasm|ico)$/.test(entry.name))
    .map((entry) => {
        const path = join(entry.parentPath, entry.name);
        return { name: path.slice(DIST.length + 1), text: readFileSync(path, 'utf8') };
    });
if (built.length === 0) fail('dist/ is empty — build the site first');
const template =
    built.find((file) => file.name === 'app-shell.html') ?? built.find((file) => file.name === '404.html') ?? built.find((file) => file.name === 'index.html');
const entryName = /<script type="module"[^>]*src="[^"]*?\/(assets\/[^"]+\.js)"/.exec(template?.text ?? '')?.[1];
if (entryName === undefined) fail("dist/'s template names no entry script");
const where = (needle) => built.filter((file) => file.text.includes(needle)).map((file) => file.name);
const problems = [];

// 1. No draft ships.
const drafts = entries.filter((entry) => entry.draft && entry.kind === 'article');
if (drafts.length === 0) fail('no draft among the articles — the fixture, writing-an-article/a-draft.mdx, is missing');
for (const draft of drafts) {
    for (const needle of [draft.path, phraseOf(draft.file)]) {
        if (needle === undefined) continue;
        for (const name of where(needle)) problems.push(`a draft is in the build — ${name}: "${needle}" (articles/${draft.file}.mdx)`);
    }
}
for (const folder of entries.filter((entry) => entry.draft && entry.kind === 'folder' && entry.path !== '')) {
    for (const name of where(`blog/${folder.path}`)) problems.push(`a draft folder is in the build — ${name}: "blog/${folder.path}" (articles/${folder.file}.mdx)`);
}

// …nor an image only drafts have. A page's images: those its body imports, and its share image; relative to `articles/`.
const imagesOf = (entry) => {
    const { body } = splitFrontmatter(textOf.get(entry.file) ?? '');
    const imported = [...body.matchAll(/from\s+['"](\.{1,2}\/[^'"]+)['"]/g)].map((match) => match[1]).filter((path) => IMAGE.test(path));
    return [...imported, ...(entry.meta.image === undefined ? [] : [entry.meta.image])].map((path) => posix.join(posix.dirname(entry.file), path));
};
const publishedImages = new Set(entries.filter((entry) => !entry.draft).flatMap(imagesOf));
const allImages = globSync('**/*', { cwd: ARTICLES }).map((name) => name.split('\\').join('/')).filter((name) => IMAGE.test(name));
const draftFolders = entries.filter((entry) => entry.draft && entry.kind === 'folder').map((entry) => entry.path);
const draftImages = new Set([
    ...entries.filter((entry) => entry.draft).flatMap(imagesOf),
    ...allImages.filter((image) => draftFolders.some((folder) => folder === '' || image.startsWith(`${folder}/`))),
]);
const assets = globSync('assets/*', { cwd: DIST }).map((name) => posix.basename(name.split('\\').join('/')));
for (const image of [...draftImages].filter((each) => !publishedImages.has(each))) {
    const stem = posix.basename(image).replace(IMAGE, '');
    const extension = IMAGE.exec(image)[0];
    // Vite names an asset `<stem>-<hash>.<extension>`.
    for (const asset of assets.filter((name) => name.startsWith(`${stem}-`) && name.endsWith(extension) && name.length - stem.length - extension.length <= 12)) {
        problems.push(`a draft's image is in the build — assets/${asset} (articles/${image})`);
    }
}

// 2 and 3. Each published body in a chunk of its own (the one named after its file) and none in the entry.
const published = entries.filter((entry) => !entry.draft && entry.hasBody && entry.kind === 'article');
let measured = 0;
for (const article of published) {
    const phrase = phraseOf(article.file, { quoted: true });
    if (phrase === undefined) continue;
    measured += 1;
    const found = where(phrase);
    if (found.includes(entryName)) problems.push(`articles/${article.file}.mdx's body is in the entry chunk, ${entryName}: "${phrase}"`);
    const own = `assets/${article.file.split('/').at(-1)}-`;
    if (!found.some((name) => name.startsWith(own) && name.endsWith('.js'))) {
        problems.push(`articles/${article.file}.mdx has no chunk of its own (${own}….js holding "${phrase}") — found in ${found.join(', ') || 'nothing'}`);
    }
}

if (problems.length > 0) fail(`\n${problems.join('\n')}`);
console.log(
    `check-dist-blog: ${drafts.length} draft(s) absent, ${[...draftImages].filter((each) => !publishedImages.has(each)).length} draft image(s) too; ${measured} of ${published.length} published bodies measured, each in its own chunk, none in ${entryName}.`,
);
