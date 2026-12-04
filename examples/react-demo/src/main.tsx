import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import '@conversationjs/react/styles.css';
import './app.css';
import { siteRoutes } from './routes';
import { SiteTheme } from './shell/SiteTheme';

// Vite's `base` ("/" here) is the router's basename, so a build served under a sub-path keeps its links under it.
const router = createBrowserRouter(siteRoutes, { basename: import.meta.env.BASE_URL });

createRoot(document.getElementById('root')!).render(
    <StrictMode>
        <SiteTheme>
            <RouterProvider router={router} />
        </SiteTheme>
    </StrictMode>,
);
