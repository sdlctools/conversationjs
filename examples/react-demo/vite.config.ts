import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
// The dev server lists your Claude Code sessions and streams one live (localhost only).
import { transcriptsVitePlugin } from '../../packages/core/src/node/index.ts';

const src = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
    plugins: [react(), transcriptsVitePlugin({ base: '/__transcripts' })],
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
});
