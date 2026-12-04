import type { RouteObject } from 'react-router';
import type { ShellHandle } from './views/main/routeHandle';
import { appPageMeta } from './views/blog/appPageMeta';
import { blogRouteMeta, blogRoutePreload } from './views/blog/blogRouteMeta';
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
            { index: true, Component: PlayerPage, handle: { title: 'pages.player' } satisfies ShellHandle },
            {
                path: 'export',
                handle: { title: 'pages.export', description: 'descriptions.export' } satisfies ShellHandle,
                lazy: async () => ({ Component: (await import('./ExportPage')).ExportPage }),
                hydrateFallbackElement: loading,
            },
            {
                path: 'code',
                handle: { title: 'pages.code', description: 'descriptions.code' } satisfies ShellHandle,
                lazy: async () => ({ Component: (await import('./CodePage')).CodePage }),
                hydrateFallbackElement: loading,
            },
            {
                // The blog: an index of folders and articles, and each article (src/views/blog, docs/design/blog.md).
                path: 'blog/*',
                // Each address's page (its title, description, share image) and its body, loaded before the app
                // replaces a page the build rendered ahead of time.
                handle: { title: 'pages.blog', meta: blogRouteMeta, preload: blogRoutePreload } satisfies ShellHandle,
                lazy: async () => ({ Component: (await import('./views/blog/BlogPage')).default }),
                hydrateFallbackElement: loading,
            },
            {
                // A page of the site written in MDX: articles/app-pages/publish-a-skill.mdx.
                path: 'publish-a-skill',
                handle: { meta: () => appPageMeta('publish-a-skill') } satisfies ShellHandle,
                lazy: async () => {
                    const { default: AppPage } = await import('./views/blog/AppPage');
                    return { Component: () => <AppPage page="publish-a-skill" /> };
                },
                hydrateFallbackElement: loading,
            },
            { path: '*', Component: NotFoundPage, handle: { title: 'pages.notFound', meta: () => ({ index: false }) } satisfies ShellHandle },
        ],
    },
];
