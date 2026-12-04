import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import '@conversationjs/react/styles.css';
import './app.css';
import { readyToReplace, siteRouter } from './appRouter';
import { SiteTheme } from './shell/SiteTheme';
import { PAGE_HEAD_ATTRIBUTE } from './views/main/siteHead';

/*
  The head: the layout renders the page's own title, description and previews' tags (`views/main/DocumentHead.tsx`),
  which React 19 adds rather than adopts. So the template's static <title> goes, and so do the tags of a page the build
  rendered ahead of time (`src/entry-server.tsx`), just before the app renders its own.
*/
const container = document.getElementById('root')!;
const render = () => {
    for (const element of document.head.querySelectorAll(`title, [${PAGE_HEAD_ATTRIBUTE}]`)) element.remove();
    createRoot(container).render(
        <StrictMode>
            <SiteTheme>
                <RouterProvider router={siteRouter()} />
            </SiteTheme>
        </StrictMode>,
    );
};

/*
  A page the build rendered ahead of time (`npm run build:static`) arrives drawn. The app **replaces** it (`createRoot`
  draws the page anew over the markup, with the reader's own colour scheme from its first render, so nothing can
  mismatch) once its lazy route and its article body are loaded, so the swap shows no empty or "Loading…" frame. A
  plain build's empty #root renders at once.
*/
if (container.hasChildNodes()) void readyToReplace().then(render, render);
else render();
