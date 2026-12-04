import type { RouteObject } from 'react-router';
import { PlayerPage } from './PlayerPage';
import { NotFoundPage } from './shell/NotFoundPage';
import { SiteLayout } from './shell/SiteLayout';

/** What a lazy page shows while its chunk loads. */
const loading = <p className="hint">Loading…</p>;

/**
 * **The site's pages** (CVJ-66, docs/design/blog.md): one layout (the header and its menu) over a path per page.
 * Every page but the player is loaded when opened: the export brings its renderer, the code page a compiler and an
 * editor, the blog its articles' index and each article its own chunk.
 */
export const siteRoutes: RouteObject[] = [
    {
        Component: SiteLayout,
        children: [
            { index: true, Component: PlayerPage },
            {
                path: 'export',
                lazy: async () => ({ Component: (await import('./ExportPage')).ExportPage }),
                hydrateFallbackElement: loading,
            },
            {
                path: 'code',
                lazy: async () => ({ Component: (await import('./CodePage')).CodePage }),
                hydrateFallbackElement: loading,
            },
            {
                // The blog: an index of folders and articles, and each article (src/views/blog, docs/design/blog.md).
                path: 'blog/*',
                lazy: async () => ({ Component: (await import('./views/blog/BlogPage')).default }),
                hydrateFallbackElement: loading,
            },
            {
                // A page of the site written in MDX: articles/app-pages/publish-a-skill.mdx.
                path: 'publish-a-skill',
                lazy: async () => {
                    const { default: AppPage } = await import('./views/blog/AppPage');
                    return { Component: () => <AppPage page="publish-a-skill" /> };
                },
                hydrateFallbackElement: loading,
            },
            { path: '*', Component: NotFoundPage },
        ],
    },
];
