import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix, relative, resolve, sep } from 'node:path';
import type { Plugin } from 'vite';

import { isAppPagePath, readArticleFiles, type ArticleSourceFile } from '../src/lib/articleFrontmatter.ts';

/**
 * **The Blog's manifest** — a Vite plugin that reads every file
 * under `src/views/blog/articles/`, checks its frontmatter
 * (`src/lib/articleFrontmatter.ts`) and answers `virtual:blog-articles` with
 * the metadata of each, and a lazy loader for each one with a body:
 *
 * ```js
 * export const articles = [
 *   { file: "getting-started/first-steps", path: "getting-started/first-steps", language: "en", kind: "article",
 *     meta: { title: "First steps", … }, hasBody: true, draft: false,
 *     load: () => import("/src/views/blog/articles/getting-started/first-steps.mdx") },
 *   …
 * ];
 * ```
 *
 * and the share images of the pages it lists, each its published URL, by its path relative to `articles/`:
 *
 * ```js
 * import shareImage0 from "/src/views/blog/articles/getting-started/cover.png?url&no-inline";
 * export const shareImages = { "getting-started/cover.png": shareImage0 };
 * ```
 *
 * `src/views/blog/articles.ts` builds the Blog's registry from it.
 *
 * - **Only metadata is eager.** Each body stays an `import()` — its own chunk,
 *   with the images it imports — so the entry chunk carries every article's
 *   title and none of its text. A frontmatter-only translation has no body,
 *   so no loader and no chunk.
 * - **A draft is left out of a production build** — no entry, so no title and
 *   no `import()`, so no chunk, no share image: nothing of it is in `dist/`. A
 *   folder whose `index.mdx` says `draft: true` is a draft with everything under it. In `yarn dev` and under
 *   Vitest (`command === "serve"`) it is listed, marked `draft`. This is why
 *   the manifest is one virtual module rather than an `import.meta.glob`:
 *   a glob's keys name every file it matches, drafts too, in the entry chunk.
 * - **A file that does not pass fails the build**, naming the file — a
 *   missing title, an unknown key, a structural key in a translation, an
 *   unsupported language, a translation with no English file, a `#` heading
 *   in a body, a share `image` that is not beside it. In `yarn dev` it is
 *   the error overlay; a folder without an `index.mdx` is a warning.
 * - **In `yarn dev`** adding, removing or editing an article reloads the
 *   manifest.
 * - **The in-app pages** (`app-pages/` — the optional Privacy Policy and
 *   Cookies Notice) are checked always but listed only with `appPages`: a
 *   build whose site operator is not configured has no legal pages, so no
 *   entry and no chunk (`src/lib/siteOperator.ts`, `.claude/rules/legal-pages.md`).
 */

const MODULE_ID = 'virtual:blog-articles';
const RESOLVED_ID = `\0${MODULE_ID}`;

/** Every `.mdx` under `dir`, as text, named relative to it with `/` separators. */
export const readArticlesDir = (dir: string): ArticleSourceFile[] =>
    readdirSync(dir, { recursive: true, encoding: 'utf8' })
        .filter((name) => name.endsWith('.mdx'))
        .map((name) => ({ name: name.split(sep).join('/'), text: readFileSync(join(dir, name), 'utf8') }));

export function blogArticles({
    dir,
    appPages = true,
    languages,
}: {
    dir: string;
    appPages?: boolean;
    /** The languages a file may be in: the site's by default (`readArticleFiles`). */
    languages?: readonly string[];
}): Plugin {
    const articlesDir = resolve(dir);
    let root = process.cwd();
    let includeDrafts = true;

    return {
        name: 'blog-articles',
        configResolved(config) {
            root = config.root;
            includeDrafts = config.command === 'serve';
        },
        resolveId(id) {
            return id === MODULE_ID ? RESOLVED_ID : undefined;
        },
        load(id) {
            if (id !== RESOLVED_ID) return undefined;
            const { entries, errors, warnings } = readArticleFiles(readArticlesDir(articlesDir), languages);
            // The one check that needs the disk: a share image names a file beside the article.
            for (const { file, meta } of entries) {
                if (meta.image !== undefined && !existsSync(join(articlesDir, dirname(file), meta.image))) {
                    errors.push(`articles/${file}.mdx: image ${meta.image} is not there`);
                }
            }
            for (const warning of warnings) this.warn(warning);
            if (errors.length > 0) this.error(`The blog's articles do not pass (src/views/blog/articles/):\n${errors.join('\n')}`);

            const listed = entries.filter((entry) => (includeDrafts || !entry.draft) && (appPages || !isAppPagePath(entry.path)));
            const lines = listed.map(({ file, path, language, kind, meta, hasBody, draft }) => {
                    const source = `/${relative(root, join(articlesDir, `${file}.mdx`))
                        .split(sep)
                        .join('/')}`;
                    const load = hasBody ? `() => import(${JSON.stringify(source)})` : 'undefined';
                    return `  { file: ${JSON.stringify(file)}, path: ${JSON.stringify(path)}, language: ${JSON.stringify(language)}, kind: ${JSON.stringify(kind)}, meta: ${JSON.stringify(meta)}, hasBody: ${hasBody}, draft: ${draft}, load: ${load} },`;
                });
            // The listed pages' share images alone: a glob of the folder would publish a draft's too. A URL, never inlined.
            const images = [
                ...new Set(listed.flatMap(({ file, meta }) => (meta.image === undefined ? [] : [posix.join(posix.dirname(file), meta.image)]))),
            ].sort();
            const imports = images.map(
                (image, index) =>
                    `import shareImage${index} from ${JSON.stringify(`/${relative(root, join(articlesDir, image)).split(sep).join('/')}?url&no-inline`)};\n`,
            );
            const shareImages = images.map((image, index) => `  ${JSON.stringify(image)}: shareImage${index},`);
            return `${imports.join('')}export const articles = [\n${lines.join('\n')}\n];\nexport const shareImages = {\n${shareImages.join('\n')}\n};\n`;
        },
        configureServer(server) {
            const refresh = (file: string) => {
                if (!file.startsWith(articlesDir) || !file.endsWith('.mdx')) return;
                for (const environment of Object.values(server.environments)) {
                    const module = environment.moduleGraph.getModuleById(RESOLVED_ID);
                    if (module !== undefined) void environment.reloadModule(module);
                }
            };
            server.watcher.on('add', refresh);
            server.watcher.on('unlink', refresh);
            server.watcher.on('change', refresh);
        },
    };
}
