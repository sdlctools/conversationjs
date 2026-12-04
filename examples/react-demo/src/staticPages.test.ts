import { describe, expect, it } from 'vitest';
import { matchRoutes } from 'react-router';

import { siteRoutes } from './routes';
import { STATIC_PAGE_SOURCES, staticPagePaths } from './staticPages';
import { blogRedirects, blogStaticPaths } from './views/blog/blogStaticPages';

/* The one list of pages a static build writes (`npm run build:static`, docs/design/blog.md). */

describe('staticPagePaths', () => {
    it("lists the site's pages and every published blog page, each once", () => {
        const paths = staticPagePaths();
        expect(paths.slice(0, 4)).toEqual(['/', '/export', '/code', '/publish-a-skill']);
        expect(paths).toEqual(
            expect.arrayContaining([
                '/blog',
                '/blog/writing-an-article',
                '/blog/writing-an-article/guide',
                '/blog/writing-an-article/agent-guide',
                '/blog/inside-conversationjs',
                '/blog/inside-conversationjs/gif-export',
            ]),
        );
        expect(new Set(paths).size).toBe(paths.length);
        expect(STATIC_PAGE_SOURCES.length).toBeGreaterThanOrEqual(2);
    });

    it('leaves a draft out, even where the manifest lists it (dev, tests)', () => {
        expect(blogStaticPaths()).not.toContain('/blog/writing-an-article/a-draft');
        expect(blogRedirects()).toEqual([]);
    });

    it('names only pages a route answers, never the not-found page, with no trailing slash', () => {
        for (const path of staticPagePaths()) {
            expect(path, path).toMatch(/^\/(?:[a-z0-9-]+(?:\/[a-z0-9-]+)*)?$/);
            const matches = matchRoutes(siteRoutes, path) ?? [];
            expect(matches.at(-1)?.route.path, path).not.toBe('*');
        }
    });
});
