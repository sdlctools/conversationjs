import type { UIMatch } from 'react-router';

import type { AppLanguage } from '../../languages';

/**
 * **What a page is, from its address alone** — what a route's `handle.meta`
 * returns for one match. A pure function of the URL and the app's data, so
 * the browser and a page rendered ahead of time (`src/entry-server.tsx`) read
 * the same thing; the shell renders it into the document's `<head>`
 * (`DocumentHead.tsx`, `.claude/rules/static-pages.md`). Every field is
 * optional: what a route leaves out, the shell fills with the app's defaults.
 */
export type PageMeta = {
    /** The page's own name, first in its title — "First steps — Blog — My App" — and its preview's headline. */
    title?: string;
    /** The page's `<meta name="description">`; without one the route's `description` key, else `app.description`. */
    description?: string;
    /** `article` (with the dates and tags below) or `website`, the default. */
    kind?: 'article' | 'website';
    /** `YYYY-MM-DD` — `article:published_time`. */
    published?: string;
    /** `YYYY-MM-DD` — `article:modified_time`. */
    modified?: string;
    tags?: readonly string[];
    /**
     * The languages the page is written in — a page of its own in each (its
     * `hreflang` alternates, the sitemap). Under another language it shows the
     * default language's text, so its canonical is the default language's
     * page. Absent: every language (a screen, translated whole by the catalogs).
     */
    languages?: readonly AppLanguage[];
    /** The canonical unprefixed app path, where it is not the address's own — an old address's article. */
    path?: string;
    /** The share image's URL (an imported asset's), nearest first already resolved; without one the site's. */
    image?: string;
    imageAlt?: string;
    /** `false`: not a page to index — no canonical, no alternates, `robots: noindex` (an address that names nothing). */
    index?: boolean;
};

/**
 * What a route may tell the shell through its `handle` (react-router's
 * per-route data, read by `Layout.tsx` with `useMatches`). Optional: a route
 * with no handle gets the shell it always had.
 */
export type ShellHandle = {
    /**
     * The screen's name — a catalog key (`pages.*`). The shell makes the page
     * title of it ("Items — My App"), names the `main`
     * landmark by it and renders it as the page's `h1`. It is also the
     * screen's identity: a navigation between two routes with the same title
     * (a Settings tab to another) stays on the screen and leaves the focus
     * where it was.
     */
    title?: string;
    /**
     * The screen's description — a catalog key — for its
     * `<meta name="description">` and its link previews. Absent: the app's own
     * (`app.description`).
     */
    description?: string;
    /**
     * **The page at this address**, for a route whose one pattern serves many
     * pages (the Blog's `/blog/*`): its name, description, dates, languages and
     * share image, from the match, in the page's language. Its `title` is the
     * page title's first part even before the screen reports it
     * (`usePageTitle`), so a page rendered ahead of time has it too.
     */
    meta?: (match: UIMatch, language: AppLanguage) => PageMeta;
    /**
     * What to load before a page the build rendered ahead of time is replaced
     * by the app (`src/main.tsx`) — the Blog's article body — so the reader
     * never sees a "Loading…" frame between the two.
     */
    preload?: (match: UIMatch, language: AppLanguage) => Promise<unknown>;
};

const handleOf = (match: UIMatch): ShellHandle | undefined => match.handle as ShellHandle | undefined;

/** The deepest matched route that describes its pages, or `undefined`. */
const metaMatchOf = (matches: readonly UIMatch[]): UIMatch | undefined => [...matches].reverse().find((match) => handleOf(match)?.meta !== undefined);

/** The page's metadata from the deepest matched route with a `meta`, or `undefined` for none. */
export const pageMetaOf = (matches: readonly UIMatch[], language: AppLanguage): PageMeta | undefined => {
    const match = metaMatchOf(matches);
    return match === undefined ? undefined : handleOf(match)?.meta?.(match, language);
};

/** The deepest matched route's description key, or `undefined` for none. */
export const descriptionKeyOf = (matches: readonly UIMatch[]): string | undefined =>
    matches.reduce<string | undefined>((key, match) => handleOf(match)?.description ?? key, undefined);

/** Everything the matched routes ask to load before the app replaces a pre-rendered page. */
export const preloadMatches = (matches: readonly UIMatch[], language: AppLanguage): Promise<unknown> =>
    Promise.all(matches.map((match) => handleOf(match)?.preload?.(match, language)));

/** The deepest matched route's title key, or `undefined` for a route that names none. */
export const titleKeyOf = (matches: readonly UIMatch[]): string | undefined =>
    matches.reduce<string | undefined>((key, match) => handleOf(match)?.title ?? key, undefined);

/**
 * Which screen the reader is on, for the focus: the route's title key — so a
 * query string or a Settings tab stays on the screen — else its path.
 */
export const screenIdOf = (matches: readonly UIMatch[]): string => titleKeyOf(matches) ?? matches[matches.length - 1]?.pathname ?? '';

/**
 * **The page title**: the most specific first, the app last — "Sample one —
 * Item — My App". `heading` is the same without the app's
 * name: the page's `h1` and its `main` landmark's name.
 */
export const pageTitleOf = (screen: string | undefined, detail: string | undefined, app: string): { title: string; heading: string } => {
    const parts = [detail, screen].filter((part): part is string => part !== undefined && part !== '');
    const heading = parts.length === 0 ? app : parts.join(' — ');
    return { heading, title: parts.length === 0 ? app : `${heading} — ${app}` };
};
