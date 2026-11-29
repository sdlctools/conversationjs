import { defineConfig } from 'tsdown';

// The library is platform-neutral (a browser can redact too); the command is Node.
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
    {
        entry: { bin: 'src/bin.ts' },
        format: 'esm',
        dts: false,
        platform: 'node',
        target: 'node24',
        sourcemap: true,
        clean: false,
        fixedExtension: false,
    },
]);
