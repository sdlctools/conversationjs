import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { conversationsVitePlugin, sessionsOptedIn } from '../../packages/server/src/index.ts';

const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig(({ command, mode }) => {
    // Reading your Claude Code sessions is opt-in: `npm run dev:sessions` (or CONVERSATIONJS_SESSIONS=1).
    // Plain `npm run dev` reads nothing, and a build never can.
    const sessions = command === 'serve' && (mode === 'sessions' || sessionsOptedIn());
    return {
        // CONVERSATIONJS_PROJECTS_DIR points it at another folder (e.g. scripts/simulate-session.mjs's) instead of ~/.claude/projects.
        plugins: [
            react(),
            conversationsVitePlugin({ base: '/__conversationjs', enabled: sessions, projectsDir: process.env.CONVERSATIONJS_PROJECTS_DIR || undefined }),
        ],
        define: { __SESSIONS_ENABLED__: JSON.stringify(sessions) },
        resolve: {
            // Develop against the libraries' sources; `npm run dev:dist` uses their built packages instead.
            alias: process.env.USE_DIST
                ? []
                : [
                      { find: /^@conversationjs\/react\/styles\.css$/, replacement: src('../../packages/react/src/styles.css') },
                      { find: /^@conversationjs\/react$/, replacement: src('../../packages/react/src/index.ts') },
                      { find: /^@conversationjs\/core$/, replacement: src('../../packages/core/src/index.ts') },
                  ],
        },
        server: { host: '127.0.0.1', port: 5180 },
    };
});
