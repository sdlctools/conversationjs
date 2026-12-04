import { createBrowserRouter, type UIMatch } from 'react-router';
import { defaultLanguage } from './languages';
import { siteRoutes } from './routes';
import { preloadMatches } from './views/main/routeHandle';

type Router = ReturnType<typeof createBrowserRouter>;

let current: Router | undefined;

/** **The site's router**, under Vite's `base` ("/" here), so a build served under a sub-path keeps its links under it. */
export const siteRouter = (): Router => (current ??= createBrowserRouter(siteRoutes, { basename: import.meta.env.BASE_URL }));

/**
 * **Ready to replace a page the build rendered ahead of time** (`src/main.tsx`, ported from the boilerplate's
 * `appRouter.ts`): the router has loaded the address's lazy route, and what its routes ask to load first
 * (`handle.preload`: the blog's article body) is in. The app's first render then draws the page as the static markup
 * had it, with no empty or "Loading…" frame between the two. Never rejects: at worst the app renders as it always does.
 */
export const readyToReplace = async (): Promise<void> => {
    const router = siteRouter();
    if (!router.state.initialized) {
        await new Promise<void>((resolve) => {
            const unsubscribe = router.subscribe((state) => {
                if (!state.initialized) return;
                unsubscribe();
                resolve();
            });
        });
    }
    const matches = router.state.matches.map((match): UIMatch => ({
        id: match.route.id,
        pathname: match.pathname,
        params: match.params,
        loaderData: undefined,
        handle: match.route.handle,
    }));
    await preloadMatches(matches, defaultLanguage).catch(() => undefined);
};
