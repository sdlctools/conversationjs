import { defineConfig } from 'tsdown';

// The library is platform-neutral: it runs in a browser Worker and in Node. Fonts stay files (fonts/), found from
// dist/ by `new URL('../fonts/…', import.meta.url)`.
export default defineConfig([
    {
        entry: { index: 'src/index.ts' },
        format: 'esm',
        platform: 'neutral',
        target: 'es2022',
        dts: { tsconfig: 'tsconfig.build.json' },
        sourcemap: true,
        clean: true,
    },
]);
