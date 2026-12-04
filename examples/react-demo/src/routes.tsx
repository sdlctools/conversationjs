import type { RouteObject } from 'react-router';
import { PlayerPage } from './PlayerPage';
import { ComingPage } from './shell/ComingPage';
import { NotFoundPage } from './shell/NotFoundPage';
import { SiteLayout } from './shell/SiteLayout';

/** What a lazy page shows while its chunk loads. */
const loading = <p className="hint">Loading…</p>;

/**
 * **The site's pages** (CVJ-66, docs/design/blog.md): one layout (the header and its menu) over a path per page.
 * Export GIF and Get the code are loaded when opened, not with the player: the export brings its renderer, the code
 * page a compiler and an editor.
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
            { path: 'blog/*', element: <ComingPage title="Blog" /> },
            { path: 'publish-a-skill', element: <ComingPage title="Publish a skill" /> },
            { path: '*', Component: NotFoundPage },
        ],
    },
];
