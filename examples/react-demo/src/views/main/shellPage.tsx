import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import Box from '@mui/material/Box';
import { useMatches, useNavigationType } from 'react-router';
import { useTranslation } from '../../i18n';
import { visuallyHidden } from '../../design-system/components/a11y';
import { asAppLanguage } from '../../i18n';
import { DocumentHead } from './DocumentHead';
import { createPageTitleStore, type PageTitleStore } from './pageTitle';
import { descriptionKeyOf, pageMetaOf, pageTitleOf, screenIdOf, titleKeyOf } from './routeHandle';

/** The `main` landmark's id — the skip link's target. */
export const MAIN_ID = 'main-content';

export type ShellPage = {
    /** For `PageTitleContext.Provider`: what the screen reports (its record's name, its own `h1`). */
    pageStore: PageTitleStore;
    /** The document's head — `<title>`, description, previews (`DocumentHead.tsx`); render it anywhere. */
    head: ReactNode;
    /** Spread on the `main` landmark: its id, its ref, `tabIndex={-1}` and its name. */
    mainProps: { id: string; ref: RefObject<HTMLElement | null>; tabIndex: -1; 'aria-label': string };
    /** The page's `h1`, visually hidden — `null` while the screen renders its own. First inside `main`. */
    hiddenHeading: ReactNode;
    /** The skip link's target. */
    focusMain: () => void;
};

/**
 * **The page a layout frames** — what both layouts (`Layout.tsx`, the shell;
 * `FullPageLayout.tsx`, a page with no sidebar) do the same way:
 *
 * - the title from the route's handle and the record a screen reports
 *   (`pageTitle.ts`): the document's `<title>` and head, the `main`
 *   landmark's name and — unless the screen renders its own — the page's one
 *   `h1`, visually hidden;
 * - **the focus on a navigation**: a move to another screen takes it to the
 *   new page's heading, which a screen reader then reads. Not on the first
 *   load (the browser announces the page), and not within a screen (its
 *   identity is its route's title key, so a Settings tab leaves it alone). A
 *   layout that mounts *because* of a navigation — from the shell to a full
 *   page and back — counts it as one: the router says it arrived by a link
 *   (`PUSH` / `REPLACE`), not by a load or the history (`POP`).
 */
export const useShellPage = (): ShellPage => {
    const matches = useMatches();
    const navigationType = useNavigationType();
    const { t, i18n } = useTranslation();
    const [pageStore] = useState(createPageTitleStore);
    const detail = useSyncExternalStore(pageStore.subscribe, pageStore.getDetail, pageStore.getDetail);
    const ownHeading = useSyncExternalStore(pageStore.subscribe, pageStore.getOwnHeadings, pageStore.getOwnHeadings) > 0;
    const titleKey = titleKeyOf(matches);
    /*
      What the route says of the page at this address (`handle.meta`, the
      Blog's): its name comes first in the title even before the screen
      reports it — which it does in an effect, so a page rendered ahead of
      time (`src/entry-server.tsx`) has it only from here.
    */
    const meta = pageMetaOf(matches, asAppLanguage(i18n.language));
    const screenName = titleKey === undefined ? undefined : t(titleKey);
    const shownDetail = detail ?? meta?.title;
    const { title, heading } = pageTitleOf(screenName, shownDetail, t('app.brandText'));
    const atHome = matches[matches.length - 1]?.pathname === '/';

    const mainRef = useRef<HTMLElement>(null);
    /** The hidden `h1` took the focus, and a screen's own may yet replace it. */
    const shellHeadingFocusedRef = useRef(false);
    const focusMain = useCallback(() => mainRef.current?.focus(), []);
    const focusPageHeading = useCallback(() => {
        const main = mainRef.current;
        if (main === null) return;
        const h1 = main.querySelector<HTMLElement>('h1');
        if (h1 === null) {
            main.focus();
            return;
        }
        // A screen's own heading is not focusable; made so for this, and only
        // by script (`-1`), so the tab order does not change.
        if (!h1.hasAttribute('tabindex')) h1.setAttribute('tabindex', '-1');
        h1.focus();
        shellHeadingFocusedRef.current = h1.dataset.shellHeading !== undefined;
    }, []);

    /*
      After a tick, so the new screen has mounted and said whether it renders
      its own heading. A move the cleanup cancels before it fired (a second
      effect run under StrictMode, or a quicker navigation) is forgotten, so
      the next run still sees it as a move.
    */
    const screenId = screenIdOf(matches);
    const [mountedByLink] = useState(() => navigationType !== 'POP');
    const shownScreenRef = useRef<string | null>(null);
    useEffect(() => {
        const previous = shownScreenRef.current;
        shownScreenRef.current = screenId;
        const moved = previous === null ? mountedByLink : previous !== screenId;
        if (!moved) return;
        let fired = false;
        const timer = setTimeout(() => {
            fired = true;
            focusPageHeading();
        }, 0);
        return () => {
            clearTimeout(timer);
            if (!fired) shownScreenRef.current = previous;
        };
    }, [screenId, mountedByLink, focusPageHeading]);

    /*
      A screen whose heading arrives after its record (a record being fetched)
      replaces the hidden one while it has the focus — which would drop the
      focus on the body. Hand it on to the new heading.
    */
    useEffect(() => {
        if (!ownHeading || !shellHeadingFocusedRef.current) return;
        shellHeadingFocusedRef.current = false;
        const active = document.activeElement;
        if (active === null || active === document.body) focusPageHeading();
    }, [ownHeading, focusPageHeading]);

    return {
        pageStore,
        head: (
            <DocumentHead
                title={title}
                name={atHome ? t('app.brandText') : (shownDetail ?? screenName ?? t('app.brandText'))}
                meta={meta}
                descriptionKey={descriptionKeyOf(matches)}
            />
        ),
        mainProps: { id: MAIN_ID, ref: mainRef, tabIndex: -1, 'aria-label': heading },
        hiddenHeading: ownHeading ? null : (
            <Box component="h1" data-shell-heading="" data-testid="layout-page-heading" sx={{ ...visuallyHidden, '&:focus': { outline: 'none' } }}>
                {heading}
            </Box>
        ),
        focusMain,
    };
};
