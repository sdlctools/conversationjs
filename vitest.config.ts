import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { readFileSync } from 'node:fs';
import { blogPlugins } from './examples/react-demo/plugins/blogPlugins.ts';

// Tests run against the sources, never a stale build in dist/.
const coreSource = fileURLToPath(new URL('./packages/core/src/index.ts', import.meta.url));
const exportSource = fileURLToPath(new URL('./packages/export/src/index.ts', import.meta.url));
const reactSource = fileURLToPath(new URL('./packages/react/src/index.ts', import.meta.url));
const reactCodeSource = fileURLToPath(new URL('./packages/react/src/code/index.ts', import.meta.url));
const codeLayoutSource = fileURLToPath(new URL('./packages/core/src/code-layout.ts', import.meta.url));
const elementSource = fileURLToPath(new URL('./packages/element/src/index.ts', import.meta.url));
const elementCodeSource = fileURLToPath(new URL('./packages/element/src/code/index.ts', import.meta.url));
const elementClassSource = fileURLToPath(new URL('./packages/element/src/class.ts', import.meta.url));
const redactSource = fileURLToPath(new URL('./packages/redact/src/index.ts', import.meta.url));

/** The packages' version (all six share it). */
const packagesVersion: string = JSON.parse(readFileSync(new URL('./packages/core/package.json', import.meta.url), 'utf8')).version;

/** The libraries' sources, for every project (exact names, so a subpath never lands on an index). */
const sources = [
    { find: /^@conversationjs\/core$/, replacement: coreSource },
    { find: /^@conversationjs\/core\/code-layout$/, replacement: codeLayoutSource },
    { find: /^@conversationjs\/export$/, replacement: exportSource },
    { find: /^@conversationjs\/react$/, replacement: reactSource },
    { find: /^@conversationjs\/react\/code$/, replacement: reactCodeSource },
    { find: /^@conversationjs\/element$/, replacement: elementSource },
    { find: /^@conversationjs\/element\/code$/, replacement: elementCodeSource },
    { find: /^@conversationjs\/element\/class$/, replacement: elementClassSource },
    { find: /^@conversationjs\/redact$/, replacement: redactSource },
];

export default defineConfig({
    test: {
        projects: [
            { resolve: { alias: sources }, test: { name: 'core', root: 'packages/core', environment: 'node', include: ['test/**/*.test.ts'] } },
            // The release scripts (scripts/bump-version.mjs, scripts/release.mjs).
            { test: { name: 'scripts', root: 'scripts', environment: 'node', include: ['test/**/*.test.ts'] } },
            {
                resolve: { alias: sources },
                test: { name: 'server', root: 'packages/server', environment: 'node', include: ['test/**/*.test.ts'] },
            },
            {
                resolve: { alias: sources },
                test: { name: 'redact', root: 'packages/redact', environment: 'node', include: ['test/**/*.test.ts'] },
            },
            {
                resolve: { alias: sources },
                test: { name: 'export', root: 'packages/export', environment: 'node', include: ['test/**/*.test.ts'], testTimeout: 30_000 },
            },
            {
                resolve: { alias: sources },
                test: { name: 'react', root: 'packages/react', environment: 'jsdom', include: ['test/**/*.test.tsx'], setupFiles: ['test/setup.ts'] },
            },
            {
                resolve: { alias: sources },
                test: { name: 'element', root: 'packages/element', environment: 'jsdom', include: ['test/**/*.test.ts?(x)'], setupFiles: ['test/setup.ts'] },
            },
            {
                resolve: { alias: sources },
                // The blog's manifest and its MDX, as the site's Vite config compiles them.
                plugins: blogPlugins(fileURLToPath(new URL('./examples/react-demo/src/views/blog/articles', import.meta.url))),
                // The packages' version, as the site's build defines it (the header shows it).
                define: { __CONVERSATIONJS_VERSION__: JSON.stringify(packagesVersion) },
                test: {
                    name: 'example',
                    root: 'examples/react-demo',
                    environment: 'jsdom',
                    // The pages' tests, and the ported design system's beside its components (src/design-system).
                    include: ['test/**/*.test.ts?(x)', 'src/**/*.test.ts?(x)'],
                    setupFiles: ['test/setup.ts'],
                },
            },
        ],
    },
});
