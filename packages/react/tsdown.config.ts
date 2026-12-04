import { defineConfig } from 'tsdown';

export default defineConfig({
    entry: { index: 'src/index.ts', code: 'src/code/index.ts' },
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    dts: { tsconfig: 'tsconfig.build.json' },
    sourcemap: true,
    clean: true,
    deps: { neverBundle: ['react', 'react/jsx-runtime', '@conversationjs/core', '@conversationjs/export'] },
    // The components are client code; the code generator is plain functions, callable from a server component too.
    outputOptions: { banner: (chunk) => (chunk.isEntry && chunk.name === 'index' ? "'use client';" : '') },
});
