import { APP_PAGES } from './routes';
import { blogStaticPaths } from './views/blog/blogStaticPages';

/**
 * **The pages a static build writes** (`npm run build:static`, docs/design/blog.md): the one list. Each source gives
 * app paths (`/export`, `/blog/writing-an-article`), each rendered into `dist/<path>/index.html`, which GitHub Pages
 * serves with status 200 and which link previews and search engines read.
 *
 * **A page joins by a line here.** Only pages the same for every reader. Any other address (an unknown one) reaches
 * the app through `404.html`.
 */
export const STATIC_PAGE_SOURCES: readonly (() => readonly string[])[] = [
    // The site's own pages.
    () => ['/', '/export', '/redact', '/code'],
    // The pages written in MDX: Publish a skill, For agents.
    () => APP_PAGES.map((page) => `/${page}`),
    // The blog: its index, folders and published articles.
    blogStaticPaths,
];

/** Every page the static build writes, each once, in the list's order. */
export const staticPagePaths = (): string[] => [...new Set(STATIC_PAGE_SOURCES.flatMap((source) => source()))];
