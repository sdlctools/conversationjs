/** The blog's manifest (`plugins/blogArticles.ts`): every article file's metadata, and a lazy loader for each body. */
declare module 'virtual:blog-articles' {
    import type { ArticleManifestEntry } from './lib/articleFrontmatter';
    import type { MDXContent } from 'mdx/types';
    /** One article file's metadata, plus a lazy loader for its body (its own chunk) where it has one. */
    export const articles: readonly (ArticleManifestEntry & { load?: () => Promise<{ default: MDXContent }> })[];
}
