/** The blog's manifest (`plugins/blogArticles.ts`): every article file's metadata, and a lazy loader for each body. */
declare module 'virtual:blog-articles' {
    import type { ArticleManifestEntry } from './lib/articleFrontmatter';
    import type { MDXContent } from 'mdx/types';
    /** One article file's metadata, plus a lazy loader for its body (its own chunk) where it has one. */
    export const articles: readonly (ArticleManifestEntry & { load?: () => Promise<{ default: MDXContent }> })[];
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
