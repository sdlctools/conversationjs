import { defineConfig } from 'tsdown';

export default defineConfig({
    entry: { index: 'src/index.ts', cli: 'src/cli.ts' },
    format: 'esm',
    platform: 'node',
    target: 'node20',
    dts: { tsconfig: 'tsconfig.build.json' },
    sourcemap: true,
    clean: true,
    // "type": "module": plain .js, as the exports map says.
    fixedExtension: false,
    external: [/^node:/, '@conversationjs/core', 'ws'],
});
