import { defineConfig } from 'tsdown';

export default defineConfig({
    entry: { index: 'src/index.ts' },
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    dts: { tsconfig: 'tsconfig.build.json' },
    sourcemap: true,
    clean: true,
    external: ['react', 'react/jsx-runtime', '@conversationjs/core', '@conversationjs/export'],
    outputOptions: { banner: "'use client';" },
});
