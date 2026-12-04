import type { AppLanguage } from '../../languages';
import { localizedText, type LocalizedText } from '../../lib/localizedText';
import { BLOG_ROOT, blogPageOf, blogParentOf, findBlogFolder, type BlogFolder } from './articles';

/**
 * **What a Blog page is, as metadata** — for the page title today, and for
 * whatever describes the page to the outside later (`<meta>` tags, a link
 * preview, a page rendered ahead of time). Pure: from the path under `/blog/`
 * and the registry only, so a prerenderer gets the same answer as the screen.
 *
 * - `title`: an article's or a folder's name in `language` (English where it
 *   has none); absent for the Blog's own index (the route's title is enough)
 *   and an address that names nothing.
 * - `description`: an article's `description`, else its `summary`; a folder's
 *   `description`, else its `summary`.
 * - `image` / `imageAlt`: the page's share image, relative to `articles/`
 *   (`getting-started/cover.png`) — the article's own, else the nearest
 *   folder's above it, else the Blog's (`articles/index.mdx`). Each language's
 *   file first, then the English one.
 * - `languages`: what the page is written in — an article's bodies; a folder
 *   is in every language it has a name in.
 * - `path`: the canonical path under `/blog/` (a `redirectFrom` address gives
 *   its article's), without a language prefix.
 */
export type BlogPageMeta = {
    kind: 'article' | 'folder' | 'redirect' | 'missing';
    /** The canonical path under `/blog/` — `""` for the Blog's own index. */
    path: string;
    title?: string;
    description?: string;
    image?: string;
    imageAlt?: string;
    /** `YYYY-MM-DD`, an article's. */
    published?: string;
    modified?: string;
    tags?: readonly string[];
    languages: readonly AppLanguage[];
};

const languagesOf = (text: LocalizedText): AppLanguage[] => Object.keys(text) as AppLanguage[];

/** The share image nearest a page: its own, then its folders', walking up to the Blog's. */
const nearestImage = (
    own: { image?: LocalizedText; imageAlt?: LocalizedText } | undefined,
    folder: string,
    language: AppLanguage,
): { image?: string; imageAlt?: string } => {
    const chain: { image?: LocalizedText; imageAlt?: LocalizedText }[] = own === undefined ? [] : [own];
    for (let at = folder; at !== ''; at = blogParentOf(at)) {
        const found: BlogFolder | undefined = findBlogFolder(at);
        if (found !== undefined) chain.push(found);
    }
    if (BLOG_ROOT !== undefined) chain.push(BLOG_ROOT);
    const level = chain.find((candidate) => candidate.image !== undefined);
    if (level?.image === undefined) return {};
    return {
        image: localizedText(level.image, language),
        ...(level.imageAlt !== undefined && { imageAlt: localizedText(level.imageAlt, language) }),
    };
};

export const blogPageMeta = (path: string, language: AppLanguage): BlogPageMeta => {
    const page = blogPageOf(path);
    switch (page.kind) {
        case 'article': {
            const { article } = page;
            return {
                kind: 'article',
                path: article.path,
                title: localizedText(article.title, language),
                description: localizedText(article.description ?? article.summary, language),
                ...nearestImage(article, blogParentOf(article.path), language),
                ...(article.date !== undefined && { published: article.date }),
                ...((article.updated ?? article.date) !== undefined && { modified: article.updated ?? article.date }),
                ...(article.tags !== undefined && { tags: article.tags }),
                languages: article.languages,
            };
        }
        case 'redirect':
            return { kind: 'redirect', path: page.to.path, title: localizedText(page.to.title, language), languages: page.to.languages };
        case 'folder': {
            const folder = page.folder ?? BLOG_ROOT;
            const described = folder?.description ?? folder?.summary;
            return {
                kind: 'folder',
                path: page.folder?.path ?? '',
                ...(page.folder !== undefined && { title: localizedText(page.folder.title, language) }),
                ...(described !== undefined && { description: localizedText(described, language) }),
                ...nearestImage(undefined, page.folder?.path ?? '', language),
                languages: folder === undefined ? ['en'] : languagesOf(folder.title),
            };
        }
        case 'missing':
            return { kind: 'missing', path, languages: [] };
    }
};
