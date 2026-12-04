import mdx from '@mdx-js/rollup';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import type { Plugin } from 'vite';
import { blogArticles } from './blogArticles.ts';

/**
 * **The blog's build plugins** (CVJ-68, docs/design/blog.md), for the site's Vite config and for its tests (the root
 * `vitest.config.ts`) alike, so both compile the articles the same way:
 *
 * 1. `blogArticles`: the manifest (`virtual:blog-articles`): checked frontmatter, eager metadata, a lazy `import()` per
 *    body, drafts left out of a build.
 * 2. MDX, before the React plugin (`enforce: 'pre'`): `.mdx` only (no `.md`), GitHub's Markdown (remark-gfm), the
 *    frontmatter parsed away (remark-frontmatter): `blogArticles` reads it instead. An `?raw` import is left alone,
 *    so it stays the file's text.
 *
 * The site's config adds React over `.mdx` too (`react({ include: /\.(mdx|js|jsx|ts|tsx)$/ })`).
 */
export const blogPlugins = (articlesDir: string): Plugin[] => {
    const mdxPlugin = mdx({ mdExtensions: [], include: /\.mdx$/, remarkPlugins: [remarkFrontmatter, remarkGfm] }) as Plugin & {
        transform: (code: string, id: string) => unknown;
    };
    return [
        blogArticles({ dir: articlesDir }),
        {
            ...mdxPlugin,
            enforce: 'pre',
            transform: (code: string, id: string) => (/[?&]raw\b/.test(id) ? undefined : mdxPlugin.transform(code, id)),
        } as Plugin,
    ];
};
