import { BLOG_ARTICLES, BLOG_FOLDERS } from './articles';

/**
 * **The Blog's pages a static build writes** (`src/staticPages.ts`) — its
 * index, every folder and every published article, as unprefixed app paths.
 * A production manifest holds no draft, article or folder; the filters keep
 * a dev or test run honest too.
 */
export const blogStaticPaths = (): string[] => [
    '/blog',
    ...BLOG_FOLDERS.filter((folder) => !folder.draft).map((folder) => `/blog/${folder.path}`),
    ...BLOG_ARTICLES.filter((article) => !article.draft).map((article) => `/blog/${article.path}`),
];

/** The Blog's old addresses (`redirectFrom`) and where each leads — unprefixed app paths. */
export const blogRedirects = (): { from: string; to: string }[] =>
    BLOG_ARTICLES.filter((article) => !article.draft).flatMap((article) =>
        (article.redirectFrom ?? []).map((from) => ({ from: `/blog/${from}`, to: `/blog/${article.path}` })),
    );
