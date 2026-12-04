import { defineConfig } from 'tsdown';

// The library is platform-neutral (a browser can redact too); the command is Node.
export default defineConfig([
    {
        // The browser's redaction worker is built next to index.js (redactInWorker finds it as ./worker.js).
        entry: { index: 'src/index.ts', worker: 'src/browser/worker.ts' },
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
