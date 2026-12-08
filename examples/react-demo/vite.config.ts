import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { conversationsVitePlugin, sessionsOptedIn } from '../../packages/server/src/index.ts';
import { agentFilesPlugin } from './plugins/agentFiles.ts';
import { blogPlugins } from './plugins/blogPlugins.ts';

const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));
/** The packages' version (all six share it): the header shows it (src/shell/version.ts). */
const version: string = JSON.parse(readFileSync(src('../../packages/core/package.json'), 'utf8')).version;

export default defineConfig(({ command, mode }) => {
    // Reading your Claude Code sessions is opt-in: `npm run dev:sessions` (or CONVERSATIONJS_SESSIONS=1).
    // Plain `npm run dev` reads nothing, and a build never can.
    const sessions = command === 'serve' && (mode === 'sessions' || sessionsOptedIn());
    return {
        // CONVERSATIONJS_PROJECTS_DIR points it at another folder (e.g. scripts/simulate-session.mjs's) instead of ~/.claude/projects.
        plugins: [
            // The blog first (its manifest, then MDX before React: plugins/blogPlugins.ts), then React, over `.mdx` too.
            ...blogPlugins(src('src/views/blog/articles')),
            react({ include: /\.(mdx|js|jsx|ts|tsx)$/ }),
            // For agents: /for-agents.md, the conversationjs skill and /llms.txt, from the For agents page.
            agentFilesPlugin({ articlesDir: src('src/views/blog/articles'), siteUrl: loadEnv(mode, process.cwd(), 'VITE_').VITE_SITE_URL }),
            conversationsVitePlugin({ base: '/__conversationjs', enabled: sessions, projectsDir: process.env.CONVERSATIONJS_PROJECTS_DIR || undefined }),
        ],
        define: { __SESSIONS_ENABLED__: JSON.stringify(sessions), __CONVERSATIONJS_VERSION__: JSON.stringify(version) },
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
