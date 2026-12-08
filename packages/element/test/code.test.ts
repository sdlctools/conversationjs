import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseTemplate } from '@angular/compiler';
import { compileScript, compileTemplate, parse as parseVue } from '@vue/compiler-sfc';
import { format } from 'prettier';
import * as sveltePlugin from 'prettier-plugin-svelte';
import { compile as compileSvelte } from 'svelte/compiler';
import ts from 'typescript';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { PLAYER_DEFAULTS, TERMINAL_DEFAULTS, TRANSCRIPT_PLAYER_DEFAULTS, TRANSCRIPT_PLAYER_HOOK_DEFAULTS } from '@conversationjs/react';
import {
    CDN_VERSION,
    ELEMENT_DEFAULTS,
    elementAttributes,
    elementCode,
    type ElementCodeOptions,
    type ElementCodeProps,
    type ElementFramework,
} from '../src/code/index';
import '../src/index';

const UUID = '0f3c5a2e-7b41-4c9d-9e2a-1d6f8b3c4e51';
const SAMPLE = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');
const FRAMEWORKS: ElementFramework[] = ['html', 'react', 'vue', 'angular', 'svelte'];
const AWKWARD = `say "hi" & it's <b> {{ x }} {y} \\ — جلسة 🚀`;

const PROPS: ElementCodeProps[] = [
    {},
    { theme: 'light', speed: 2 },
    { loop: true, showRestart: true, startAt: 28_000 },
    { showControls: true },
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
        startAt: 12_300,
        showRestart: true,
        showControls: true,
    },
    { title: AWKWARD, history: 3 },
    { title: 'جلسة — كلود 🚀', dir: 'rtl' },
];

const CASES: ElementCodeOptions[] = [];
for (const framework of FRAMEWORKS) {
    for (const props of PROPS) {
        CASES.push({ framework, props, log: `/conversations/${UUID}.jsonl` });
        CASES.push({ framework, props, live: {} });
    }
    CASES.push({ framework, live: { server: 'ws://localhost:4777/v1/ws', session: UUID } });
    CASES.push({ framework, name: 'MySessionViewer' });
    // Titles of every length, so some elements end right at the 80th column.
    for (let n = 1; n <= 40; n++) CASES.push({ framework, props: { title: 'ab'.repeat(n) } });
}
CASES.push({ framework: 'html', cdn: false, props: { theme: 'light' } });

const prettierOptions = (framework: ElementFramework) =>
    framework === 'html'
        ? { parser: 'html' }
        : framework === 'vue'
          ? { parser: 'vue' }
          : framework === 'svelte'
            ? { parser: 'svelte', plugins: [sveltePlugin] }
            : framework === 'react'
              ? { parser: 'typescript', filepath: 'SessionReplay.tsx' }
              : { parser: 'typescript' };

const name = (options: ElementCodeOptions) => JSON.stringify(options).slice(0, 140);

/** An Angular component's template as Angular gets it: the template literal's evaluated text. */
const templateOf = (code: string): string => {
    let text: string | undefined;
    const visit = (node: ts.Node): void => {
        if (ts.isPropertyAssignment(node) && node.name.getText() === 'template' && ts.isNoSubstitutionTemplateLiteral(node.initializer))
            text = node.initializer.text;
        ts.forEachChild(node, visit);
    };
    visit(ts.createSourceFile('x.ts', code, ts.ScriptTarget.ES2022, true));
    return text!;
};

describe('the element code generator', () => {
    it("has the React components' defaults", () => {
        expect(ELEMENT_DEFAULTS).toEqual({
            ...TERMINAL_DEFAULTS,
            speed: PLAYER_DEFAULTS.speed,
            loop: PLAYER_DEFAULTS.loop,
            history: PLAYER_DEFAULTS.history,
            showThinking: PLAYER_DEFAULTS.showThinking,
            autoPlay: TRANSCRIPT_PLAYER_HOOK_DEFAULTS.autoPlay,
            reducedMotion: TRANSCRIPT_PLAYER_HOOK_DEFAULTS.reducedMotion,
            startAt: TRANSCRIPT_PLAYER_HOOK_DEFAULTS.startAt,
            showRestart: TRANSCRIPT_PLAYER_DEFAULTS.showRestart,
            showControls: TRANSCRIPT_PLAYER_DEFAULTS.showControls,
        });
    });

    it('writes show-controls only when it is on, in every framework', () => {
        for (const framework of FRAMEWORKS) {
            expect(elementCode({ framework, props: { showControls: true } }).code).toContain('show-controls');
            expect(elementCode({ framework, props: { showControls: false } }).code).not.toContain('show-controls');
        }
    });

    it("asks the CDN for this package's release line", () => {
        const { version } = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')) as { version: string };
        expect(version.split('.').slice(0, 2).join('.')).toBe(CDN_VERSION);
    });

    it('writes plain HTML with only what differs from the defaults', () => {
        expect(elementCode({ log: `/conversations/${UUID}.jsonl`, props: { theme: 'light', rows: 18, loop: true, autoPlay: true } }).code)
            .toBe(`<!-- public/conversations/${UUID}.jsonl on your site; mask secrets before publishing it: npx conversationjs-redact -->
<script
  type="module"
  src="https://cdn.jsdelivr.net/npm/@conversationjs/element@${CDN_VERSION}/+esm"
></script>

<conversation-player
  src="/conversations/${UUID}.jsonl"
  theme="light"
  loop
></conversation-player>
`);
    });

    it('writes React 19 with numbers and booleans as values, and "false" for an attribute on by default', () => {
        expect(elementCode({ framework: 'react', log: `/conversations/${UUID}.jsonl`, props: { rows: 12, chrome: false, autoPlay: false, loop: true } }).code)
            .toBe(`import "@conversationjs/element/react";

// public/conversations/${UUID}.jsonl on your site; mask secrets before publishing it: npx conversationjs-redact

export default function SessionReplay() {
  return (
    <conversation-player
      src="/conversations/${UUID}.jsonl"
      rows={12}
      chrome="false"
      loop
      autoplay={false}
    />
  );
}
`);
        expect(elementCode({ framework: 'react', live: {} })).toMatchObject({ fileName: 'LiveSession.tsx', logFile: null, setup: null });
        expect(elementCode({ framework: 'react', live: {} }).code).toContain('history={1}');
        expect(elementCode({ framework: 'react' }).install).toBe('npm install @conversationjs/element');
    });

    it('names the files and says what each framework needs', () => {
        expect(elementCode({}).fileName).toBe('session-replay.html');
        expect(elementCode({}).install).toBeNull();
        expect(elementCode({ framework: 'vue' })).toMatchObject({ fileName: 'SessionReplay.vue', install: 'npm install @conversationjs/element' });
        expect(elementCode({ framework: 'vue' }).setup?.code).toContain('isCustomElement: (tag) => tag === "conversation-player"');
        expect(elementCode({ framework: 'angular', name: 'MySessionViewer' }).fileName).toBe('my-session-viewer.component.ts');
        expect(elementCode({ framework: 'svelte', live: {} })).toMatchObject({ fileName: 'LiveSession.svelte', logFile: null });
        expect(elementCode({ live: {} }).code).toContain('history="1"');
    });

    it('gives a preview the attributes its HTML writes, in the same order', () => {
        for (const options of CASES) {
            const html = new DOMParser().parseFromString(elementCode({ ...options, framework: 'html' }).code, 'text/html');
            const written = [...html.querySelector('conversation-player')!.attributes].map((a) => [a.name, a.value]);
            const given = elementAttributes(options).map(([n, v]) => [n, v === true ? '' : v]);
            expect(given, name(options)).toEqual(written);
        }
        expect(elementAttributes({ log: '/a.jsonl', props: { loop: true, theme: 'light' } })).toEqual([
            ['src', '/a.jsonl'],
            ['theme', 'light'],
            ['loop', true],
        ]);
    });

    it('lays its code out as Prettier does', async () => {
        for (const options of CASES) {
            const { code } = elementCode(options);
            expect(code, name(options)).toBe(await format(code, prettierOptions(options.framework ?? 'html')));
        }
    });

    it('keeps the log path in its comment, whatever the path holds, in every framework', () => {
        const HOSTILE = [
            '/a\nalert(1)//.jsonl',
            '/a\u2028alert(1)//.jsonl',
            '/a--><img src=x onerror=alert(1)>.jsonl',
            '/a--!>x.jsonl',
            '/a</script><img src=x>.jsonl',
        ];
        for (const log of HOSTILE) {
            const say = JSON.stringify(log);
            // HTML: one comment, and no element the path put there.
            const html = new DOMParser().parseFromString(elementCode({ log, cdn: false }).code, 'text/html');
            const comments = html.createNodeIterator(html, NodeFilter.SHOW_COMMENT);
            let count = 0;
            while (comments.nextNode()) count += 1;
            expect(count, say).toBe(1);
            expect(html.querySelector('img'), say).toBeNull();
            expect(html.querySelector('conversation-player')?.getAttribute('src'), say).toBe(log);
            // The scripts: the comment is one line, the code compiles.
            for (const framework of ['react', 'angular'] as const) {
                const code = elementCode({ framework, log }).code;
                const out = ts.transpileModule(code, { reportDiagnostics: true, fileName: 'x.tsx', compilerOptions: { jsx: ts.JsxEmit.Preserve } });
                expect(out.diagnostics ?? [], `${framework} ${say}`).toEqual([]);
                expect(out.outputText, `${framework} ${say}`).not.toMatch(/(^|\n)\s*alert/);
            }
            const vue = parseVue(elementCode({ framework: 'vue', log }).code, { filename: 'SessionReplay.vue' });
            expect(vue.errors, `vue ${say}`).toEqual([]);
            expect(vue.descriptor.scriptSetup?.content, `vue ${say}`).toContain('import "@conversationjs/element"');
            const svelte = compileSvelte(elementCode({ framework: 'svelte', log }).code, { filename: 'SessionReplay.svelte' });
            expect(svelte.js.code, `svelte ${say}`).toContain('@conversationjs/element');
            expect(svelte.js.code, `svelte ${say}`).not.toMatch(/(^|\n)\s*alert/);
        }
    });

    it('writes Vue that compiles, the tag a custom element', () => {
        for (const options of CASES.filter((c) => c.framework === 'vue')) {
            const { descriptor, errors } = parseVue(elementCode(options).code, { filename: 'SessionReplay.vue' });
            expect(errors, name(options)).toEqual([]);
            compileScript(descriptor, { id: 'x' });
            const template = compileTemplate({
                source: descriptor.template!.content,
                filename: 'SessionReplay.vue',
                id: 'x',
                compilerOptions: { isCustomElement: (tag) => tag === 'conversation-player' },
            });
            expect(template.errors, name(options)).toEqual([]);
        }
    });

    it('writes Svelte that compiles, with the braces of a title kept as text', () => {
        for (const options of CASES.filter((c) => c.framework === 'svelte')) {
            expect(() => compileSvelte(elementCode(options).code, { filename: 'SessionReplay.svelte' }), name(options)).not.toThrow();
        }
        const { js } = compileSvelte(elementCode({ framework: 'svelte', props: { title: AWKWARD } }).code, { filename: 'x.svelte' });
        expect(js.code).toContain('{{ x }} {y}');
    });

    it('writes an Angular template that parses, with the braces of a title kept as text', () => {
        for (const options of CASES.filter((c) => c.framework === 'angular')) {
            const template = templateOf(elementCode(options).code);
            const parsed = parseTemplate(template, 'session-replay.component.html');
            expect(parsed.errors ?? [], name(options)).toEqual([]);
        }
        // A title with {{ }} is bound as a string literal: its value is the title, not an interpolation.
        const template = templateOf(elementCode({ framework: 'angular', props: { title: AWKWARD + ' `${x}`' } }).code);
        const element = parseTemplate(template, 'x.html').nodes[0] as unknown as { inputs: { name: string; value: { ast: { value: unknown } } }[] };
        expect(element.inputs.find((input) => input.name === 'window-title')!.value.ast.value).toBe(AWKWARD + ' `${x}`');
    });

    describe('typechecks the Angular components against Angular', () => {
        const dir = mkdtempSync(join(tmpdir(), 'cvj-element-code-'));
        afterAll(() => rmSync(dir, { recursive: true, force: true }));
        it('every case', () => {
            const files = CASES.filter((c) => c.framework === 'angular').map((options, i) => {
                const path = join(dir, `case${i}.component.ts`);
                writeFileSync(path, elementCode(options).code);
                return path;
            });
            const root = resolve(__dirname, '../../..');
            const program = ts.createProgram(files, {
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.ESNext,
                moduleResolution: ts.ModuleResolutionKind.Bundler,
                experimentalDecorators: true,
                strict: true,
                noEmit: true,
                skipLibCheck: true,
                types: [],
                lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
                paths: {
                    '@conversationjs/element': [resolve(root, 'packages/element/src/index.ts')],
                    '@angular/core': [resolve(root, 'node_modules/@angular/core')],
                },
                baseUrl: root,
            });
            const errors = ts
                .getPreEmitDiagnostics(program)
                .filter((d) => d.file && files.includes(d.file.fileName))
                .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
            expect(errors).toEqual([]);
        }, 60_000);
    });

    describe("typechecks the React components against React 19 and the element's JSX declaration", () => {
        const dir = mkdtempSync(join(tmpdir(), 'cvj-element-react-'));
        afterAll(() => rmSync(dir, { recursive: true, force: true }));
        it('every case', () => {
            const files = CASES.filter((c) => c.framework === 'react').map((options, i) => {
                const path = join(dir, `Case${i}.tsx`);
                writeFileSync(path, elementCode(options).code);
                return path;
            });
            const root = resolve(__dirname, '../../..');
            const program = ts.createProgram(files, {
                target: ts.ScriptTarget.ES2022,
                module: ts.ModuleKind.ESNext,
                moduleResolution: ts.ModuleResolutionKind.Bundler,
                jsx: ts.JsxEmit.ReactJSX,
                strict: true,
                noEmit: true,
                skipLibCheck: true,
                types: [],
                lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
                paths: {
                    '@conversationjs/element/react': [resolve(root, 'packages/element/src/react.ts')],
                    react: [resolve(root, 'node_modules/@types/react/index.d.ts')],
                    'react/jsx-runtime': [resolve(root, 'node_modules/@types/react/jsx-runtime.d.ts')],
                    '@conversationjs/core': [resolve(root, 'packages/core/src/index.ts')],
                },
                baseUrl: root,
            });
            const errors = ts
                .getPreEmitDiagnostics(program)
                .filter((d) => d.file && files.includes(d.file.fileName))
                .map((d) => `${d.file!.fileName}: ${ts.flattenDiagnosticMessageText(d.messageText, '\n')}`);
            expect(errors).toEqual([]);
        }, 60_000);
    });

    it('writes HTML that plays, and an awkward title reads back as typed', async () => {
        vi.stubGlobal(
            'fetch',
            vi.fn(async () => new Response(SAMPLE)),
        );
        const holder = document.createElement('div');
        holder.innerHTML = elementCode({ log: `/conversations/${UUID}.jsonl`, props: { title: AWKWARD, autoPlay: false, startAt: 20_000 } }).code;
        document.body.appendChild(holder);
        const player = holder.querySelector('conversation-player')!;
        expect(player.getAttribute('window-title')).toBe(AWKWARD);
        await vi.waitFor(() => expect(player.position).toBe(20_000));
        expect(player.playing).toBe(false);
        expect(player.shadowRoot!.querySelector('.cvj-title')).toHaveTextContent(AWKWARD);
        holder.remove();
        vi.unstubAllGlobals();
    });
});
