import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { defineConfig } from 'tsdown';

/** `import text from './file?raw'`, as Vite reads it (the tests and the example app use Vite): the file's text. */
const raw = {
    name: 'raw',
    resolveId(source: string, importer: string | undefined) {
        if (source.endsWith('?raw') && importer) return `${resolve(dirname(importer), source.slice(0, -'?raw'.length))}?raw`;
        return null;
    },
    load(id: string) {
        if (!id.endsWith('?raw')) return null;
        return `export default ${JSON.stringify(readFileSync(id.slice(0, -'?raw'.length), 'utf8'))};`;
    },
};

// The element runs in browsers; core stays a dependency (jsDelivr's /+esm resolves it for a script tag). The
// terminal's stylesheet (core's terminal.css) is inlined as a string, for the shadow root.
export default defineConfig({
    entry: { index: 'src/index.ts', class: 'src/class.ts', code: 'src/code/index.ts', react: 'src/react.ts' },
    format: 'esm',
    platform: 'browser',
    target: 'es2022',
    dts: { tsconfig: 'tsconfig.build.json' },
    sourcemap: true,
    clean: true,
    plugins: [raw],
});
