import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests run against the sources, never a stale build in dist/.
const coreSource = fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url));
const exportSource = fileURLToPath(new URL('./packages/export/src/index.ts', import.meta.url));
const reactSource = fileURLToPath(new URL('./packages/react/src/index.ts', import.meta.url));
const reactCodeSource = fileURLToPath(new URL('./packages/react/src/code/index.ts', import.meta.url));

export default defineConfig({
    test: {
        projects: [
            { test: { name: 'core', root: 'packages/core', environment: 'node', include: ['test/**/*.test.ts'] } },
            {
                resolve: { alias: { '@conversationjs/core': coreSource } },
                test: { name: 'server', root: 'packages/server', environment: 'node', include: ['test/**/*.test.ts'] },
            },
            {
                resolve: { alias: { '@conversationjs/core': coreSource } },
                test: { name: 'redact', root: 'packages/redact', environment: 'node', include: ['test/**/*.test.ts'] },
            },
            {
                resolve: { alias: { '@conversationjs/core': coreSource } },
                test: { name: 'export', root: 'packages/export', environment: 'node', include: ['test/**/*.test.ts'], testTimeout: 30_000 },
            },
            {
                resolve: { alias: { '@conversationjs/core': coreSource, '@conversationjs/export': exportSource } },
                test: { name: 'react', root: 'packages/react', environment: 'jsdom', include: ['test/**/*.test.tsx'], setupFiles: ['test/setup.ts'] },
            },
            {
                resolve: {
                    alias: [
                        { find: /^@conversationjs\/core$/, replacement: coreSource },
                        { find: /^@conversationjs\/export$/, replacement: exportSource },
                        { find: /^@conversationjs\/react$/, replacement: reactSource },
                    ],
                },
                test: { name: 'element', root: 'packages/element', environment: 'jsdom', include: ['test/**/*.test.ts?(x)'], setupFiles: ['test/setup.ts'] },
            },
            {
                resolve: {
                    alias: [
                        { find: /^@conversationjs\/core$/, replacement: coreSource },
                        { find: /^@conversationjs\/export$/, replacement: exportSource },
                        { find: /^@conversationjs\/react$/, replacement: reactSource },
                        { find: /^@conversationjs\/react\/code$/, replacement: reactCodeSource },
                    ],
                },
                test: {
                    name: 'example',
                    root: 'examples/react-demo',
                    environment: 'jsdom',
                    include: ['test/**/*.test.tsx'],
                    setupFiles: ['test/setup.ts'],
                },
            },
        ],
    },
});
