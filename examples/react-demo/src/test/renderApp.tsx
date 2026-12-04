import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { siteRoutes } from '../routes';
import { SiteTheme } from '../shell/SiteTheme';

/**
 * **The whole site at `path`**: the real routes under a memory router, inside the site's theme: the header, its menu
 * and the page, as a reader at that address sees them. Returns the router too, so a test can read where a click took
 * it (`router.state.location.pathname`). Ported from the boilerplate's `src/test/renderApp.tsx`.
 */
export const renderApp = (path = '/') => {
    const router = createMemoryRouter(siteRoutes, { initialEntries: [path] });
    const view = render(
        <SiteTheme>
            <RouterProvider router={router} />
        </SiteTheme>,
    );
    return { ...view, router };
};
