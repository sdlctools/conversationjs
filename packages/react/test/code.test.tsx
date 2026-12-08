import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { format } from 'prettier';
import ts from 'typescript';
import { afterAll, describe, expect, it } from 'vitest';
import { jsString, reactCode, type CodeProps, type ReactCodeOptions } from '../src/code/index';

/**
 * The value of `source`, which must be one string literal and nothing else: read by TypeScript's parser, not run.
 * Undefined when it's anything else or doesn't parse.
 */
const stringLiteralValue = (source: string): string | undefined => {
    if (ts.transpileModule(source, { reportDiagnostics: true }).diagnostics?.length) return undefined;
    const [statement, ...rest] = ts.createSourceFile('literal.ts', source, ts.ScriptTarget.Latest).statements;
    if (rest.length || !statement || !ts.isExpressionStatement(statement) || !ts.isStringLiteral(statement.expression)) return undefined;
    return statement.expression.text;
};

const UUID = '0f3c5a2e-7b41-4c9d-9e2a-1d6f8b3c4e51';

/** A spread of options: every form and loading, no props, a few, all of them, long and awkward strings. */
const CASES: ReactCodeOptions[] = [];
const PROPS: CodeProps[] = [
    {},
    { theme: 'light', speed: 2 },
    { loop: true },
    { showRestart: true },
    { showControls: true },
    { startAt: 28_000 },
    { showRestart: true, startAt: 1500, theme: 'light' },
    {
        title: '~/projects/app — claude',
        theme: 'light',
        rows: 24,
        dir: 'auto',
        chrome: false,
        scrollback: false,
        showTokens: false,
        expandable: false,
        label: 'A session',
        speed: 4,
        loop: true,
        autoPlay: false,
        history: 'instant',
        showThinking: true,
        reducedMotion: 'ignore',
        showRestart: true,
        showControls: true,
        startAt: 12_300,
    },
    { title: 'say "hi" & it\'s \\ fine', history: 3 },
    { title: 'جلسة — كلود 🚀', dir: 'rtl' },
    { title: '会话记录：图片导入任务的重试与测试 🚀🚀', theme: 'light' },
    { title: '会话记录：图片导入任务', theme: 'light', rows: 20 },
    { title: '🧑‍💻🧑‍💻🧑‍💻🧑‍💻🧑‍💻 the team at work', rows: 30 },
    { title: 'éééééééééééééééééééé café', speed: 2 },
];
for (const form of ['player', 'hook'] as const)
    for (const load of ['url', 'import'] as const)
        for (const props of PROPS) {
            CASES.push({ form, load, props, log: load === 'url' ? `/conversations/${UUID}.jsonl` : `./conversations/${UUID}.jsonl` });
            CASES.push({ form, load, props });
        }
for (const props of PROPS) {
    CASES.push({ form: 'live', props });
    CASES.push({ form: 'live', props, session: UUID, server: 'ws://localhost:4777/v1/ws' });
}

// Titles of every length, wide and narrow, so some lines end right at the 80th column.
for (let n = 1; n <= 36; n++)
    for (const unit of ['会', '🚀', 'e\u0301', 'ab'])
        for (const form of ['player', 'live'] as const) CASES.push({ form, props: { title: unit.repeat(n), theme: 'light' } });

const name = (options: ReactCodeOptions) => JSON.stringify(options).slice(0, 120);

describe('the React code generator', () => {
    it('writes TranscriptPlayer with only what differs from the defaults', () => {
        expect(reactCode({ log: `/conversations/${UUID}.jsonl`, props: { theme: 'dark', rows: 18, speed: 1, loop: false } }).code)
            .toBe(`import { TranscriptPlayer, fromUrl } from "@conversationjs/react";
import "@conversationjs/react/styles.css";

// public/conversations/${UUID}.jsonl on your site; mask secrets before publishing it: npx conversationjs-redact
const source = fromUrl(
  "/conversations/${UUID}.jsonl",
);

export default function SessionReplay() {
  return <TranscriptPlayer source={source} />;
}
`);
    });

    it('splits the props between the hook and the Terminal', () => {
        const { code } = reactCode({ form: 'hook', load: 'import', log: './session.jsonl', props: { theme: 'light', speed: 2, showRestart: true } });
        expect(code).toContain('import log from "./session.jsonl?raw";');
        expect(code).toContain('const player = useTranscriptPlayer(log, { speed: 2 });');
        expect(code).toContain('<Terminal frame={player.frame} theme="light" />');
        expect(code).toContain('onClick={player.restart}');
    });

    it('writes the start position', () => {
        expect(reactCode({ props: { startAt: 28_000 } }).code).toContain('<TranscriptPlayer source={source} startAt={28000} />');
        expect(reactCode({ form: 'hook', props: { startAt: 28_000 } }).code).toContain('useTranscriptPlayer(source, { startAt: 28000 })');
        expect(reactCode({ props: { startAt: 0 } }).code).toContain('<TranscriptPlayer source={source} />');
    });

    it('starts a live session at its last turn unless told otherwise', () => {
        expect(reactCode({ form: 'live' }).code).toContain('<TranscriptPlayer source={source} history={1} />');
        expect(reactCode({ form: 'live', props: { history: 'animate' } }).code).toContain('<TranscriptPlayer source={source} />');
        expect(reactCode({ form: 'live', session: UUID }).code).toContain(`useLiveSession(client, "${UUID}")`);
        expect(reactCode({ form: 'live' }).logFile).toBeNull();
    });

    it("writes TranscriptPlayer's buttons only when they are on", () => {
        expect(reactCode({ props: { showControls: true } }).code).toMatch(/<TranscriptPlayer[^>]*\bshowControls\b/s);
        expect(reactCode({ form: 'live', props: { showControls: true, showRestart: true } }).code).toMatch(/showRestart\s+showControls/);
        expect(reactCode({ props: { showControls: false } }).code).not.toContain('showControls');
        expect(reactCode({}).code).not.toContain('showControls');
    });

    it('says where the log goes', () => {
        expect(reactCode({ log: '/conversations/a.jsonl' }).logFile).toEqual({ path: 'conversations/a.jsonl', relativeTo: 'public' });
        expect(reactCode({ load: 'import', log: './conversations/a.jsonl' }).logFile).toEqual({ path: 'conversations/a.jsonl', relativeTo: 'component' });
        expect(reactCode({ name: 'Demo' }).fileName).toBe('Demo.tsx');
    });

    it('writes strings that read back as typed', () => {
        for (const text of ['plain', 'say "hi"', "it's", `both ' and "`, 'back\\slash', 'new\nline', 'جلسة 🚀', '\u2028', '\u0001']) {
            expect(stringLiteralValue(jsString(text))).toBe(text);
        }
    });

    it('keeps the log path in its comment, whatever the path holds', () => {
        const statements = (code: string) => ts.createSourceFile('x.tsx', code, ts.ScriptTarget.Latest, false, ts.ScriptKind.TSX).statements.length;
        const plain = statements(reactCode({ log: '/conversations/a.jsonl' }).code);
        for (const log of ['/a\nalert(1)//.jsonl', '/a\r\nalert(1)//.jsonl', '/a\u2028alert(1)//.jsonl', '/a-->x.jsonl', '/a</script>x.jsonl']) {
            const { code } = reactCode({ log });
            const transpiled = ts.transpileModule(code, { reportDiagnostics: true, fileName: 'x.tsx', compilerOptions: { jsx: ts.JsxEmit.Preserve } });
            expect(transpiled.diagnostics ?? [], JSON.stringify(log)).toEqual([]);
            expect(statements(code), JSON.stringify(log)).toBe(plain);
            expect(code).toContain(jsString(log));
        }
    });

    it('lays its code out as Prettier does', async () => {
        for (const options of CASES) {
            const { code } = reactCode(options);
            expect(code, name(options)).toBe(await format(code, { parser: 'typescript' }));
        }
    });

    describe('typechecks against the packages', () => {
        const dir = mkdtempSync(join(tmpdir(), 'cvj-code-'));
        afterAll(() => rmSync(dir, { recursive: true, force: true }));

        it('every form, loading and spread of props', () => {
            const files = CASES.map((options, i) => {
                const path = join(dir, `Case${i}.tsx`);
                writeFileSync(path, reactCode(options).code);
                return path;
            });
            const shims = join(dir, 'shims.d.ts');
            writeFileSync(shims, "declare module '*?raw' { const text: string; export default text; }\ndeclare module '*.css';\n");
            const root = resolve(__dirname, '../..');
            const program = ts.createProgram([...files, shims], {
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.ESNext,
                moduleResolution: ts.ModuleResolutionKind.Bundler,
                jsx: ts.JsxEmit.ReactJSX,
                strict: true,
                noEmit: true,
                skipLibCheck: true,
                lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'],
                types: [],
                typeRoots: [resolve(root, '../node_modules/@types')],
                paths: {
                    '@conversationjs/react': [resolve(root, 'react/src/index.ts')],
                    '@conversationjs/core': [resolve(root, 'core/src/index.ts')],
                    '@conversationjs/export': [resolve(root, 'export/src/index.ts')],
                    react: [resolve(root, '../node_modules/@types/react/index.d.ts')],
                    'react/jsx-runtime': [resolve(root, '../node_modules/@types/react/jsx-runtime.d.ts')],
                },
            });
            const errors = ts
                .getPreEmitDiagnostics(program)
                .filter((d) => d.file && files.includes(d.file.fileName))
                .map((d) => `${d.file!.fileName.split('/').at(-1)}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
            expect(errors).toEqual([]);
        }, 60_000);
    });
});
