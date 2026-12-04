import type { PageMeta } from '../main/routeHandle';
import { APP_PAGES_FOLDER } from '../../lib/articleFrontmatter';
import { appPageFiles } from './articles';

/**
 * **An app page's head** (`articles/app-pages/<page>.mdx`, `AppPage.tsx`): its title and its description (else its
 * summary), from its frontmatter, as its route's `handle.meta`, so the title and the link previews have them before the
 * page renders and in a page rendered ahead of time.
 */
export const appPageMeta = (page: string): PageMeta => {
    const file = appPageFiles().find((entry) => entry.path === `${APP_PAGES_FOLDER}/${page}` && entry.language === 'en');
    if (file === undefined) return { index: false };
    return { title: file.title, ...(file.summary !== undefined && { description: file.summary }) };
};
