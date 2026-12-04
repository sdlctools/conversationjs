import { defineConfig } from 'tsdown';

export default defineConfig({
    entry: { index: 'src/index.ts', cli: 'src/cli.ts' },
    format: 'esm',
    platform: 'node',
    target: 'node24',
    dts: { tsconfig: 'tsconfig.build.json' },
    sourcemap: true,
    clean: true,
    // "type": "module": plain .js, as the exports map says.
    fixedExtension: false,
    deps: { neverBundle: [/^node:/, '@conversationjs/core', 'ws'] },
});
