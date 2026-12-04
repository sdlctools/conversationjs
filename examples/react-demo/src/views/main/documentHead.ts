import { defaultLanguage, type AppLanguage } from '../../languages';
import { localizedAppPath } from '../../lib/languagePath';

/**
 * **A page's `<head>`, as data** — the tags search engines and link previews
 * (which run no JavaScript) read: the description, the canonical URL, the
 * `hreflang` alternates, Open Graph and Twitter's card. Pure: the shell
 * renders the list (`DocumentHead.tsx`, React 19 hoists each tag into
 * `<head>`), and so does a page rendered ahead of time, through the same
 * component (`src/entry-server.tsx`). `.claude/rules/static-pages.md` §2.
 *
 * Absolute URLs — the canonical, `og:url`, the alternates, the image — need
 * the site's address (`VITE_SITE_URL`). Without it those tags are left out
 * and the rest is written.
 *
 * Every page's URL ends in a slash: the `<path>/index.html` a static host
 * serves it from.
 */

/** Open Graph's locale for each language — a new language adds its own (a compile error until it does). */
export const OG_LOCALES: Record<AppLanguage, string> = { en: 'en_US' };

/**
 * **The site's root URL** — `VITE_SITE_URL`'s origin with the deployment's
 * base (`BASE_PATH`, Vite's `base`): `https://example.org/` or
 * `https://example.org/app/`, ending in a slash. `undefined` where it is unset,
 * empty or not a URL.
 */
export const siteRootOf = (siteUrl: string | undefined, base: string): string | undefined => {
    if (siteUrl === undefined || siteUrl.trim() === '') return undefined;
    try {
        const root = new URL(base.endsWith('/') ? base : `${base}/`, siteUrl.trim());
        return root.protocol === 'http:' || root.protocol === 'https:' ? root.href : undefined;
    } catch {
        return undefined;
    }
};

/** An unprefixed app path, ending in a slash — `/blog/x` → `/blog/x/`. */
export const withTrailingSlash = (path: string): string => (path.endsWith('/') ? path : `${path}/`);

/** A page's address in a language, absolute — `https://example.org/he/blog/x/`. `root` ends in a slash; `path` is unprefixed. */
export const pageUrlOf = (root: string, path: string, language: AppLanguage): string =>
    `${root}${localizedAppPath(withTrailingSlash(path), language).slice(1)}`;

export type DocumentHeadInput = {
    /** The page's language — its URL's. */
    language: AppLanguage;
    /** The page's unprefixed app path — `/blog/x`, `/`. */
    path: string;
    /** The page's own name, for a preview's headline — "First steps"; the site's name on the front page. */
    name: string;
    description: string;
    siteName: string;
    kind: 'article' | 'website';
    published?: string;
    modified?: string;
    tags?: readonly string[];
    /** The languages the page is written in; under any other its canonical is the default language's page. */
    languages: readonly AppLanguage[];
    /** `false`: an address that names nothing — `noindex`, and no canonical or alternates. */
    index: boolean;
    /** `siteRootOf(VITE_SITE_URL, base)`; `undefined` leaves out every tag that needs an absolute URL. */
    siteRoot: string | undefined;
    /** The share image: its URL (an asset's, `/assets/x-hash.png`, or absolute) and its words. */
    image?: { url: string; alt?: string };
};

/** One tag of the head — a `<meta>` (by `name` or Open Graph's `property`) or a `<link>`. */
export type HeadTag =
    | { tag: 'meta'; name: string; content: string }
    | { tag: 'meta'; property: string; content: string }
    | { tag: 'link'; rel: 'canonical' | 'alternate'; href: string; hrefLang?: string };

/** The page's canonical URL: its own in a language it is written in, else the default language's page. */
export const canonicalUrlOf = (root: string, input: Pick<DocumentHeadInput, 'path' | 'language' | 'languages'>): string =>
    pageUrlOf(root, input.path, input.languages.includes(input.language) ? input.language : defaultLanguage);

const IMAGE_TYPES: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

/** **The tags**, in the order they are written. */
export const documentHeadTags = (input: DocumentHeadInput): HeadTag[] => {
    const { language, languages, siteRoot } = input;
    const named = (name: string, content: string | undefined): HeadTag[] => (content === undefined || content === '' ? [] : [{ tag: 'meta', name, content }]);
    const property = (key: string, content: string | undefined): HeadTag[] =>
        content === undefined || content === '' ? [] : [{ tag: 'meta', property: key, content }];

    const indexed = input.index && siteRoot !== undefined;
    const canonical = indexed ? canonicalUrlOf(siteRoot, input) : undefined;
    const alternates: HeadTag[] =
        indexed && languages.length > 1
            ? [
                  ...languages.map((alt): HeadTag => ({ tag: 'link', rel: 'alternate', hrefLang: alt, href: pageUrlOf(siteRoot, input.path, alt) })),
                  ...(languages.includes(defaultLanguage)
                      ? [{ tag: 'link', rel: 'alternate', hrefLang: 'x-default', href: pageUrlOf(siteRoot, input.path, defaultLanguage) } as const]
                      : []),
              ]
            : [];
    const image = input.image === undefined || siteRoot === undefined ? undefined : { ...input.image, url: new URL(input.image.url, siteRoot).href };
    const imageType = image === undefined ? undefined : IMAGE_TYPES[/\.([a-z]+)(?:[?#].*)?$/i.exec(image.url)?.[1]?.toLowerCase() ?? ''];

    return [
        ...named('description', input.description),
        ...(input.index ? [] : named('robots', 'noindex')),
        ...(canonical === undefined ? [] : [{ tag: 'link', rel: 'canonical', href: canonical } as const]),
        ...alternates,
        ...property('og:type', input.kind),
        ...property('og:site_name', input.siteName),
        ...property('og:title', input.name),
        ...property('og:description', input.description),
        ...property('og:url', canonical),
        ...property('og:locale', OG_LOCALES[language]),
        ...languages.filter((alt) => alt !== language).flatMap((alt) => property('og:locale:alternate', OG_LOCALES[alt])),
        ...(image === undefined ? [] : [...property('og:image', image.url), ...property('og:image:type', imageType), ...property('og:image:alt', image.alt)]),
        ...(input.kind === 'article'
            ? [
                  ...property('article:published_time', input.published),
                  ...property('article:modified_time', input.modified),
                  ...(input.tags ?? []).flatMap((tag) => property('article:tag', tag)),
              ]
            : []),
        ...named('twitter:card', image === undefined ? 'summary' : 'summary_large_image'),
        ...named('twitter:title', input.name),
        ...named('twitter:description', input.description),
        ...(image === undefined ? [] : [...named('twitter:image', image.url), ...named('twitter:image:alt', image.alt)]),
    ];
};
