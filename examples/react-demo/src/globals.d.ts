/**
 * The blog's manifest (`plugins/blogArticles.ts`): every article file's metadata, a lazy loader for each body, and the
 * listed pages' share images.
 */
declare module 'virtual:blog-articles' {
    import type { ArticleManifestEntry } from './lib/articleFrontmatter';
    import type { MDXContent } from 'mdx/types';
    /** One article file's metadata, plus a lazy loader for its body (its own chunk) where it has one. */
    export const articles: readonly (ArticleManifestEntry & { load?: () => Promise<{ default: MDXContent }> })[];
    /** Each listed page's share image, by its path relative to `articles/` (`getting-started/cover.png`) → its published URL. */
    export const shareImages: Readonly<Record<string, string>>;
}

/** The site's own `import.meta.env` variables (Vite's `ImportMetaEnv`, augmented). */
interface ImportMetaEnv {
    /**
     * The site's address (`https://conversationjs.dev`) for every absolute URL in a page's head: the canonical,
     * `og:url`, the share image; and for `sitemap.xml` and `robots.txt` in `npm run build:static`. Unset, those are left
     * out (`views/main/siteHead.ts`).
     */
    readonly VITE_SITE_URL?: string;
}
