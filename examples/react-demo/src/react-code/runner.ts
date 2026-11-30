import * as React from 'react';
import * as JsxRuntime from 'react/jsx-runtime';
import * as Conversation from '@conversationjs/react';
import { transform } from 'sucrase';
import type { ComponentType } from 'react';

/*
  Runs the React code page's code in this page (docs/design/react-code.md, "The preview"). The code is compiled by
  sucrase (types stripped, JSX to calls, imports to require), then evaluated with a `require` that knows only a fixed
  table: React, @conversationjs/react (this page's own copy), its stylesheet, and the logs the page holds. It runs only
  what the editor holds: nothing here reads code from the page's URL or from anywhere else.
*/

export interface CodeError {
    /** What went wrong, for the reader. */
    message: string;
    /** Where, in the code as written (1-based); compile errors only. */
    line?: number;
    column?: number;
    stage: 'compile' | 'run';
}

export type Compiled = { ok: true; js: string } | { ok: false; error: CodeError };

/** TSX to JavaScript that `evaluate` can run. */
export function compile(code: string): Compiled {
    try {
        const { code: js } = transform(code, {
            transforms: ['typescript', 'jsx', 'imports'],
            jsxRuntime: 'automatic',
            production: true,
            filePath: 'component.tsx',
        });
        return { ok: true, js };
    } catch (error) {
        const loc = (error as { loc?: { line: number; column: number } }).loc;
        const message = (error instanceof Error ? error.message : String(error)).replace(/^Error transforming [^:]+: /, '').replace(/\s*\(\d+:\d+\)$/, '');
        return { ok: false, error: { message, stage: 'compile', ...(loc && { line: loc.line, column: loc.column }) } };
    }
}

/** A path as both the code's URLs and its imports name it: `/a/b.jsonl`, `./a/b.jsonl?raw` and `a/b.jsonl` are one file. */
export const fileKey = (path: string): string => path.replace(/\?raw$/, '').replace(/^\.?\//, '');

/**
 * The logs the page holds, under the paths the code names them by. `fromUrl` and a bundled `?raw` import read them
 * from here; a path that isn't here goes to the network, as it would on a real site.
 */
export class VirtualFiles {
    private files = new Map<string, string>();

    set(path: string, text: string): void {
        this.files.set(fileKey(path), text);
    }
    delete(path: string): void {
        this.files.delete(fileKey(path));
    }
    text(path: string): string | undefined {
        return this.files.get(fileKey(path));
    }
    get paths(): string[] {
        return [...this.files.keys()];
    }
}

const IMPORTABLE = ['react', '@conversationjs/react', '@conversationjs/react/styles.css', 'a log, as …/<file>.jsonl?raw'];

const asModule = (exports: object) => ({ __esModule: true, ...exports });

/** The modules the code may import, with `fromUrl` reading the page's files first. */
function modules(files: VirtualFiles): Record<string, object> {
    const fromUrl: typeof Conversation.fromUrl = (url, options) => {
        const text = files.text(url);
        return text === undefined ? Conversation.fromUrl(url, options) : Conversation.fromText(text, url);
    };
    return {
        react: asModule(React),
        'react/jsx-runtime': asModule(JsxRuntime),
        '@conversationjs/react': asModule({ ...Conversation, fromUrl }),
        // The page has the stylesheet already.
        '@conversationjs/react/styles.css': asModule({}),
    };
}

export type Evaluated = { ok: true; Component: ComponentType } | { ok: false; error: CodeError };

/** Runs compiled code and takes its component: the default export, or else the only exported function. */
export function evaluate(js: string, files: VirtualFiles): Evaluated {
    const table = modules(files);
    const require = (specifier: string): object => {
        const known = table[specifier];
        if (known) return known;
        if (specifier.endsWith('?raw')) {
            const text = files.text(specifier);
            if (text === undefined)
                throw new Error(`There's no ${specifier.replace(/\?raw$/, '')} in this preview; it holds ${files.paths.join(', ') || 'no log'}.`);
            return asModule({ default: text });
        }
        throw new Error(`The preview can't import "${specifier}": it can import ${IMPORTABLE.join(', ')}.`);
    };
    const module = { exports: {} as Record<string, unknown> };
    try {
        new Function('require', 'module', 'exports', js)(require, module, module.exports);
    } catch (error) {
        return { ok: false, error: { message: error instanceof Error ? error.message : String(error), stage: 'run' } };
    }
    const exported = module.exports;
    const functions = Object.entries(exported).filter(([name, value]) => name !== '__esModule' && typeof value === 'function');
    const Component = (typeof exported.default === 'function' ? exported.default : functions.length === 1 ? functions[0]![1] : undefined) as
        ComponentType | undefined;
    if (!Component)
        return { ok: false, error: { message: 'Export a component to preview it: `export default function SessionReplay() { … }`.', stage: 'run' } };
    return { ok: true, Component };
}
