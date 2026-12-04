import { lazy, type LazyExoticComponent } from 'react';
import type { MDXContent } from 'mdx/types';
import { articles as manifest } from 'virtual:blog-articles';

import { supportedLanguages, type AppLanguage } from '../../languages';
import { APP_PAGES_FOLDER, isAppPagePath, type ArticleFrontmatter } from '../../lib/articleFrontmatter';
import type { LocalizedText } from '../../lib/localizedText';

/**
 * **The Blog** — articles written as MDX, in folders that nest, each
 * at a fixed address under `/blog/`. This file is the Blog's one registry: the
 * sidebar's Blog folder, the index pages (`/blog`, `/blog/<folder>`), each
 * article's title, breadcrumbs and page title are read off it.
 *
 * **Nothing here is written by hand**: the registry is built from
 * the files' own frontmatter, which the build reads and checks
 * (`plugins/blogArticles.ts`, `virtual:blog-articles`;
 * `src/lib/articleFrontmatter.ts` the schema).
 *
 * - **An article** is `articles/<path>.mdx` — its frontmatter (`title`,
 *   `summary`, and optionally `order`, `date`, `updated`, `tags`, `draft`,
 *   `description`, `image`, `redirectFrom`) and its document. Its address is
 *   `/blog/<path>`, served by the Blog's one route (`routes.tsx`).
 * - **A translation** is `articles/<path>.<xx>.mdx`, with its own `title`
 *   and `summary`; one with frontmatter alone translates the title and shows
 *   it over the English document.
 * - **A folder** is a directory; its `index.mdx` names it (`title`,
 *   `summary`, `order`) and its body, if any, introduces it on its index page.
 * - **Order**, in a folder: the articles with an `order` first, ascending;
 *   then the rest by `date`, newest first; then by title. Folders by `order`,
 *   then title.
 * - **A draft** is listed in `yarn dev`, marked, and is not in a production
 *   build at all. A folder is one with `draft: true` in its `index.mdx`, and
 *   then so is everything under it.
 *
 * The article's title is its page's `h1` (the screen renders it), so the
 * document itself starts below it, at `##`. The how-to is itself an article:
 * `articles/writing-an-article/guide.mdx`.
 *
 * **`articles/app-pages/` is not the Blog's** (`isAppPagePath`): the legal
 * pages live there, so they are checked and compiled like articles, but no
 * list here holds them — `appPageFiles` / `appPageDocument` are their way in
 * (`views/legal/`).
 */

export type BlogFolder = {
    /** `getting-started`, `guides/printing` — the address under `/blog/`. */
    path: string;
    title: LocalizedText;
    /** A line about it, from its `index.mdx`. */
    summary?: LocalizedText;
    /** The page's description for search and sharing (`blogPageMeta`); without one, the summary. */
    description?: LocalizedText;
    order?: number;
    /** The share image of every page under it with none nearer — each language's file, relative to `articles/`. */
    image?: LocalizedText;
    imageAlt?: LocalizedText;
    /** Its `index.mdx`'s `draft`, or a folder's above it: listed only in `yarn dev`, marked, and all under it with it. */
    draft: boolean;
};

export type BlogArticleEntry = {
    /** `getting-started/first-steps` — the address under `/blog/`, and the file under `articles/`. */
    path: string;
    title: LocalizedText;
    /** One line under its title on the index pages. */
    summary: LocalizedText;
    /** The page's `<meta name="description">`. */
    description?: LocalizedText;
    /** Pinned to the top of its folder, ascending. */
    order?: number;
    /** `YYYY-MM-DD` — published. */
    date?: string;
    /** `YYYY-MM-DD` — last changed in substance. */
    updated?: string;
    tags?: readonly string[];
    /** Listed only in `yarn dev`, marked. */
    draft: boolean;
    /**
     * Its share image: each language's file — a translation's own,
     * else the English one — relative to `articles/` (`getting-started/cover.png`).
     */
    image?: LocalizedText;
    imageAlt?: LocalizedText;
    /** The languages it has a body in — a page of its own in each; another language shows the English body. */
    languages: readonly AppLanguage[];
    /** Old paths that lead here. */
    redirectFrom?: readonly string[];
};

/* --- the manifest -------------------------------------------------- */

type Entry = (typeof manifest)[number];

/** The manifest's files, grouped: `article:<path>` or `folder:<path>` → language → file. */
const grouped = new Map<string, Map<AppLanguage, Entry>>();
for (const entry of manifest) {
    const key = `${entry.kind}:${entry.path}`;
    if (!grouped.has(key)) grouped.set(key, new Map());
    grouped.get(key)!.set(entry.language, entry);
}

/** One text key across a page's files — English required, as every language falls back to it. */
const localized = (files: Map<AppLanguage, Entry>, key: 'title' | 'summary' | 'description' | 'imageAlt'): LocalizedText | undefined => {
    const english = files.get('en')?.meta[key];
    if (english === undefined) return undefined;
    const text: LocalizedText = { en: english };
    // Every file's own (English again too: the same text), so this holds for any list of languages.
    for (const [language, file] of files) {
        const value = file.meta[key];
        if (value !== undefined) text[language] = value;
    }
    return text;
};

const englishOf = (files: Map<AppLanguage, Entry>): ArticleFrontmatter => files.get('en')!.meta;
const parentOf = (path: string): string => path.split('/').slice(0, -1).join('/');

/** `./cover.png` written in `getting-started/first-steps` → `getting-started/cover.png`, relative to `articles/`. */
export const articleRelativePath = (file: string, relative: string): string => {
    const parts = file.split('/').slice(0, -1);
    for (const part of relative.split('/')) {
        if (part === '..') parts.pop();
        else if (part !== '.') parts.push(part);
    }
    return parts.join('/');
};

/** A page's share image per language, resolved against the folder its files sit in — a translation's own, else the English file's. */
const imagesOf = (files: Map<AppLanguage, Entry>): LocalizedText | undefined => {
    const english = files.get('en');
    if (english?.meta.image === undefined) return undefined;
    const text: LocalizedText = { en: articleRelativePath(english.file, english.meta.image) };
    for (const [language, file] of files) {
        if (file.meta.image !== undefined) text[language] = articleRelativePath(file.file, file.meta.image);
    }
    return text;
};
const byEnglishTitle = (a: { title: LocalizedText }, b: { title: LocalizedText }) => a.title.en.localeCompare(b.title.en);

/**
 * **The order inside a folder**: pinned articles (`order`) first,
 * ascending; then dated ones, newest first; then the rest, by title.
 */
export const compareBlogArticles = (a: BlogArticleEntry, b: BlogArticleEntry): number => {
    if ((a.order === undefined) !== (b.order === undefined)) return a.order === undefined ? 1 : -1;
    if (a.order !== undefined && b.order !== undefined && a.order !== b.order) return a.order - b.order;
    if ((a.date === undefined) !== (b.date === undefined)) return a.date === undefined ? 1 : -1;
    if (a.date !== undefined && b.date !== undefined && a.date !== b.date) return a.date < b.date ? 1 : -1;
    return byEnglishTitle(a, b);
};

/** Folders by `order` (an unordered one after), then by title. */
const compareBlogFolders = (a: BlogFolder, b: BlogFolder): number =>
    (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || byEnglishTitle(a, b);

export const BLOG_ARTICLES: readonly BlogArticleEntry[] = [...grouped]
    .filter(([key]) => key.startsWith('article:') && !isAppPagePath(key.slice('article:'.length)))
    .map(([, files]): BlogArticleEntry => {
        const english = englishOf(files);
        return {
            path: files.get('en')!.path,
            title: localized(files, 'title')!,
            summary: localized(files, 'summary')!,
            description: localized(files, 'description'),
            order: english.order,
            date: english.date,
            updated: english.updated,
            tags: english.tags,
            draft: files.get('en')!.draft,
            image: imagesOf(files),
            imageAlt: localized(files, 'imageAlt'),
            // In the app's own order of languages, whatever order the files were read in.
            languages: supportedLanguages.filter((language) => files.get(language)?.hasBody === true),
            redirectFrom: english.redirectFrom,
        };
    })
    .sort(compareBlogArticles);

/** Every folder an article sits in, at every depth — named by its `index.mdx`, else by its path's last segment. */
export const BLOG_FOLDERS: readonly BlogFolder[] = (() => {
    const paths = new Set<string>();
    for (const article of BLOG_ARTICLES) {
        const parts = parentOf(article.path).split('/').filter(Boolean);
        for (let depth = 1; depth <= parts.length; depth += 1) paths.add(parts.slice(0, depth).join('/'));
    }
    for (const entry of manifest) if (entry.kind === 'folder' && entry.path !== '' && !isAppPagePath(entry.path)) paths.add(entry.path);
    // A folder with an `index.mdx` has its draft worked out by the manifest; one without takes the nearest above it.
    const draftOf = (path: string): boolean => {
        const files = grouped.get(`folder:${path}`);
        if (files !== undefined) return files.get('en')!.draft;
        return path !== '' && draftOf(parentOf(path));
    };
    return [...paths]
        .map((path): BlogFolder => {
            const files = grouped.get(`folder:${path}`);
            if (files === undefined) return { path, title: { en: path.split('/').at(-1) ?? path }, draft: draftOf(path) };
            return {
                path,
                title: localized(files, 'title')!,
                summary: localized(files, 'summary'),
                description: localized(files, 'description'),
                order: englishOf(files).order,
                image: imagesOf(files),
                imageAlt: localized(files, 'imageAlt'),
                draft: files.get('en')!.draft,
            };
        })
        .sort(compareBlogFolders);
})();

/** The Blog's own folder — `articles/index.mdx`, its share image the top of every Blog page's walk up — or `undefined` without one. */
export const BLOG_ROOT: BlogFolder | undefined = (() => {
    const files = grouped.get('folder:');
    if (files === undefined || !files.has('en')) return undefined;
    return {
        path: '',
        title: localized(files, 'title')!,
        summary: localized(files, 'summary'),
        description: localized(files, 'description'),
        image: imagesOf(files),
        imageAlt: localized(files, 'imageAlt'),
        draft: files.get('en')!.draft,
    };
})();

/* --- the files ----------------------------------------------------- */

type LazyDocument = LazyExoticComponent<MDXContent>;
type DocumentModule = { default: MDXContent };

/**
 * A body's lazy component and a way to load it ahead of its render. Once
 * loaded, the component's loader answers **at once** (a thenable that calls
 * back synchronously, which `React.lazy` takes without suspending): the app
 * replacing a page the build rendered ahead of time (`src/main.tsx`) draws the
 * article in place, with no "Loading…" frame between the two.
 */
const lazyDocument = (load: () => Promise<DocumentModule>): { Content: LazyDocument; preload: () => Promise<unknown> } => {
    let loaded: DocumentModule | undefined;
    const preload = () => load().then((module) => (loaded = module));
    const Content = lazy(() =>
        loaded === undefined ? preload() : ({ then: (resolve: (module: DocumentModule) => void) => resolve(loaded!) } as unknown as Promise<DocumentModule>),
    );
    return { Content, preload };
};

/** Every body, as `<kind>:<path>` → language → its lazy document. Each is its own chunk; a file with no body has none. */
const documents = new Map<string, Map<AppLanguage, ReturnType<typeof lazyDocument>>>();
for (const entry of manifest) {
    if (entry.load === undefined) continue;
    const key = `${entry.kind}:${entry.path}`;
    if (!documents.has(key)) documents.set(key, new Map());
    documents.get(key)!.set(entry.language, lazyDocument(entry.load));
}

/** The Blog's article files' paths and languages, translations with no body included — for the registry's test. The in-app pages (`app-pages/`) are not the Blog's. */
export const articleFiles = (): { path: string; language: AppLanguage; hasBody: boolean }[] =>
    manifest.filter((entry) => entry.kind === 'article' && !isAppPagePath(entry.path)).map(({ path, language, hasBody }) => ({ path, language, hasBody }));

/** The in-app pages' files — `app-pages/privacy`, in each language it has — for the legal pages and their tests. Empty in a build without them. */
export const appPageFiles = (): { path: string; language: AppLanguage; hasBody: boolean; title: string; summary?: string }[] =>
    manifest
        .filter((entry) => entry.kind === 'article' && isAppPagePath(entry.path))
        .map(({ path, language, hasBody, meta }) => ({ path, language, hasBody, title: meta.title, summary: meta.summary }));

const documentOf = (key: string, language: AppLanguage): { Content: LazyDocument; language: AppLanguage; preload: () => Promise<unknown> } | undefined => {
    const byLanguage = documents.get(key);
    const own = byLanguage?.get(language);
    if (own !== undefined) return { ...own, language };
    const english = byLanguage?.get('en');
    return english === undefined ? undefined : { ...english, language: 'en' };
};

/**
 * An article's document in `language` — or its English one, where that
 * language has no file or a file with frontmatter alone: `language` says
 * which it is, so the screen can pin an English fallback left to right.
 */
export const articleDocument = (path: string, language: AppLanguage) => documentOf(`article:${path}`, language);

/** An in-app page's document — `app-pages/<page>` — in `language`, or its English one. The Blog does not list these. */
export const appPageDocument = (page: string, language: AppLanguage) => documentOf(`article:${APP_PAGES_FOLDER}/${page}`, language);

/** A folder's introduction — its `index.mdx`'s body (`""`, the Blog's own index) — or `undefined` for none. */
export const folderDocument = (path: string, language: AppLanguage) => documentOf(`folder:${path}`, language);

/** Loads the body a Blog path shows in `language` (an article's, or a folder's introduction) ahead of its render. */
export const preloadBlogDocuments = (path: string, language: AppLanguage): Promise<unknown> =>
    Promise.all([articleDocument(path, language)?.preload(), folderDocument(path, language)?.preload()]);

/* --- the tree ------------------------------------------------------ */

export const findBlogArticle = (path: string): BlogArticleEntry | undefined => BLOG_ARTICLES.find((article) => article.path === path);

export const findBlogFolder = (path: string): BlogFolder | undefined => BLOG_FOLDERS.find((folder) => folder.path === path);

/** The article an old address leads to (its `redirectFrom`), or `undefined`. */
export const findBlogRedirect = (path: string): BlogArticleEntry | undefined => BLOG_ARTICLES.find((article) => article.redirectFrom?.includes(path) === true);

/** What a path under `/blog/` is — `""` the Blog's own index. The Blog's one route dispatches on it. */
export type BlogPage =
    | { kind: 'article'; article: BlogArticleEntry }
    | { kind: 'folder'; folder: BlogFolder | undefined }
    | { kind: 'redirect'; to: BlogArticleEntry }
    | { kind: 'missing' };

export const blogPageOf = (path: string): BlogPage => {
    const article = findBlogArticle(path);
    if (article !== undefined) return { kind: 'article', article };
    if (path === '') return { kind: 'folder', folder: undefined };
    const folder = findBlogFolder(path);
    if (folder !== undefined) return { kind: 'folder', folder };
    const to = findBlogRedirect(path);
    return to === undefined ? { kind: 'missing' } : { kind: 'redirect', to };
};

/** `/blog/a/b/` → `a/b`: the path under `/blog/` a pathname names. */
export const blogPathOf = (pathname: string): string => pathname.replace(/^\/blog\/?/, '').replace(/\/+$/, '');

/** The folders from the Blog's root down to `path`'s parent — a breadcrumb trail. Unregistered ones are left out. */
export const blogFolderChain = (path: string): BlogFolder[] => {
    const parts = path.split('/').slice(0, -1);
    return parts.map((_, index) => findBlogFolder(parts.slice(0, index + 1).join('/'))).filter((folder): folder is BlogFolder => folder !== undefined);
};

/** What a folder holds, one level down — `""` is the Blog's root. Folders by `order`, articles pinned first, then newest first. */
export const blogFolderContents = (path: string): { folders: BlogFolder[]; articles: BlogArticleEntry[] } => ({
    folders: BLOG_FOLDERS.filter((folder) => parentOf(folder.path) === path),
    articles: BLOG_ARTICLES.filter((article) => parentOf(article.path) === path),
});

/**
 * Every article in the order the sidebar draws them: in each folder, its
 * sub-folders' articles first (in `BLOG_FOLDERS`' order, depth first), then
 * its own — a folder's sub-folders render above its own screens (`navTree.ts`).
 */
export const blogArticlesInTreeOrder = (folder = ''): BlogArticleEntry[] => [
    ...BLOG_FOLDERS.filter((child) => parentOf(child.path) === folder).flatMap((child) => blogArticlesInTreeOrder(child.path)),
    ...BLOG_ARTICLES.filter((article) => parentOf(article.path) === folder),
];

/** How many articles sit anywhere under a folder. */
export const blogArticleCount = (path: string): number => BLOG_ARTICLES.filter((article) => article.path.startsWith(`${path}/`)).length;

/** The sidebar's id for a Blog folder — `blog` for the root. */
export const blogNavFolderId = (path: string): string => (path === '' ? 'blog' : `blog/${path}`);

/** The parent folder's path of an article or a folder. */
export const blogParentOf = parentOf;
