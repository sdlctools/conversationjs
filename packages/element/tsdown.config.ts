import { defineConfig } from 'tsdown';

// The element runs in browsers; core stays a dependency (jsDelivr's /+esm resolves it for a script tag).
export default defineConfig({
    entry: { index: 'src/index.ts' },
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    dts: { tsconfig: 'tsconfig.build.json' },
    sourcemap: true,
    clean: true,
});
