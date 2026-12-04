import { fileURLToPath } from 'node:url';
import mdx from '@mdx-js/rollup';
import react from '@vitejs/plugin-react';
import remarkFrontmatter from 'remark-frontmatter';
import remarkGfm from 'remark-gfm';
import { defineConfig } from 'vite';
import { conversationsVitePlugin, sessionsOptedIn } from '../../packages/server/src/index.ts';
import { blogArticles } from './plugins/blogArticles.ts';

const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/*
  The blog's MDX (CVJ-68, docs/design/blog.md; ported from the boilerplate): `.mdx` only (no `.md`), GitHub's Markdown
  (remark-gfm), the frontmatter parsed away (remark-frontmatter): `blogArticles` reads it instead, into
  `virtual:blog-articles`.
*/
const mdxPlugin = mdx({ mdExtensions: [], include: /\.mdx$/, remarkPlugins: [remarkFrontmatter, remarkGfm] });

export default defineConfig(({ command, mode }) => {
    // Reading your Claude Code sessions is opt-in: `npm run dev:sessions` (or CONVERSATIONJS_SESSIONS=1).
    // Plain `npm run dev` reads nothing, and a build never can.
    const sessions = command === 'serve' && (mode === 'sessions' || sessionsOptedIn());
    return {
        // CONVERSATIONJS_PROJECTS_DIR points it at another folder (e.g. scripts/simulate-session.mjs's) instead of ~/.claude/projects.
        plugins: [
            // The blog first: its manifest (checked frontmatter, eager metadata, a lazy `import()` per body, drafts left
            // out of a build), then MDX compiled before the React plugin, except an `?raw` import, which stays the
            // file's text; then React, over `.mdx` too.
            blogArticles({ dir: src('src/views/blog/articles') }),
            {
                ...mdxPlugin,
                enforce: 'pre',
                transform: (code: string, id: string) => (/[?&]raw\b/.test(id) ? undefined : mdxPlugin.transform(code, id)),
            },
            react({ include: /\.(mdx|js|jsx|ts|tsx)$/ }),
            conversationsVitePlugin({ base: '/__conversationjs', enabled: sessions, projectsDir: process.env.CONVERSATIONJS_PROJECTS_DIR || undefined }),
        ],
        define: { __SESSIONS_ENABLED__: JSON.stringify(sessions) },
        resolve: {
            // Develop against the libraries' sources; `npm run dev:dist` uses their built packages instead.
            alias: process.env.USE_DIST
                ? []
                : [
                      { find: /^@conversationjs\/react\/styles\.css$/, replacement: src('../../packages/core/src/terminal.css') },
                      { find: /^@conversationjs\/react$/, replacement: src('../../packages/react/src/index.ts') },
                      { find: /^@conversationjs\/react\/code$/, replacement: src('../../packages/react/src/code/index.ts') },
                      { find: /^@conversationjs\/element\/class$/, replacement: src('../../packages/element/src/class.ts') },
                      { find: /^@conversationjs\/element\/code$/, replacement: src('../../packages/element/src/code/index.ts') },
                      { find: /^@conversationjs\/core$/, replacement: src('../../packages/core/src/index.ts') },
                      { find: /^@conversationjs\/core\/code-layout$/, replacement: src('../../packages/core/src/code-layout.ts') },
                      { find: /^@conversationjs\/export$/, replacement: src('../../packages/export/src/index.ts') },
                      { find: /^@conversationjs\/redact$/, replacement: src('../../packages/redact/src/index.ts') },
                  ],
        },
        // The export finds its fonts, its worker and HarfBuzz's WebAssembly next to its own files: keep it (and
        // HarfBuzz) out of dependency pre-bundling.
        optimizeDeps: { exclude: ['@conversationjs/export', 'harfbuzzjs'] },
        worker: { format: 'es' },
        server: { host: '127.0.0.1', port: 5180 },
    };
});
