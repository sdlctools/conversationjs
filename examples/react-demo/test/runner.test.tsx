import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { reactCode, type ReactCodeOptions } from '@conversationjs/react/code';
import { elementCode } from '@conversationjs/element/code';
import { PreviewBridge } from '../src/react-code/bridge';
import { CodePreview } from '../src/react-code/CodePreview';
import { compile, evaluate, fileKey, VirtualFiles } from '../src/react-code/runner';

const SAMPLE = readFileSync(resolve(__dirname, '../public/sample-session.jsonl'), 'utf8');
const UUID = '0f3c5a2e-7b41-4c9d-9e2a-1d6f8b3c4e51';
const FIRST_PROMPT = 'Add retries to the image import job, with a test';

const withSample = (...paths: string[]) => {
    const files = new VirtualFiles();
    for (const path of paths) files.set(path, SAMPLE);
    return files;
};

const js = (code: string) => {
    const compiled = compile(code);
    if (!compiled.ok) throw new Error(compiled.error.message);
    return compiled.js;
};

const run = (code: string, files: VirtualFiles) => {
    const evaluated = evaluate(js(code), files);
    if (!evaluated.ok) throw new Error(evaluated.error.message);
    return evaluated.Component;
};

describe("the React code page's runner", () => {
    it('names one file by its URL, its import and its bare path', () => {
        expect(fileKey(`/conversations/${UUID}.jsonl`)).toBe(`conversations/${UUID}.jsonl`);
        expect(fileKey(`./conversations/${UUID}.jsonl?raw`)).toBe(`conversations/${UUID}.jsonl`);
    });

    for (const form of ['player', 'hook'] as const)
        for (const load of ['url', 'import'] as const)
            it(`runs the generated ${form} code, the log by ${load}, on the page's log`, async () => {
                const log = load === 'url' ? `/conversations/${UUID}.jsonl` : `./conversations/${UUID}.jsonl`;
                const options: ReactCodeOptions = { form, load, log, props: { theme: 'light', history: 'instant', reducedMotion: 'ignore' } };
                const Component = run(reactCode(options).code, withSample(log));
                const { container } = render(<Component />);
                await waitFor(() => expect(container.querySelector('.cvj-line.cvj-prompt')).toHaveTextContent(FIRST_PROMPT));
                expect(container.querySelector('.cvj-terminal')).toHaveClass('cvj-theme-light');
            });

    it("runs the React 19 code with the page's <conversation-player>, src read from the page's log", async () => {
        const log = `/conversations/${UUID}.jsonl`;
        const Component = run(
            elementCode({ framework: 'react', log, props: { theme: 'light', history: 'instant', reducedMotion: 'ignore' } }).code,
            withSample(log),
        );
        const { container } = render(<Component />);
        const player = container.querySelector('conversation-player')!;
        await waitFor(() => expect(player.shadowRoot!.querySelector('.cvj-line.cvj-prompt')).toHaveTextContent(FIRST_PROMPT));
        expect(player.theme).toBe('light');
    });

    it('compiles and evaluates the live form (the page decides whether it can connect)', () => {
        for (const session of [undefined, UUID]) {
            const compiled = compile(reactCode({ form: 'live', ...(session && { session }) }).code);
            expect(compiled.ok).toBe(true);
            if (compiled.ok) expect(evaluate(compiled.js, new VirtualFiles()).ok).toBe(true);
        }
    });

    it('says where code fails to compile, in the code as written', () => {
        // Line 2, column 14 (1-based): the `;` where an operand should be.
        expect(compile('const x = 1;\nconst a = 1 +;\n')).toEqual({ ok: false, error: { stage: 'compile', message: 'Unexpected token', line: 2, column: 14 } });
    });

    it('imports only from its table, and says what it has', () => {
        const unknown = evaluate(js('import x from "lodash";\nexport default () => x;'), new VirtualFiles());
        expect(unknown).toMatchObject({ ok: false, error: { stage: 'run' } });
        if (!unknown.ok) expect(unknown.error.message).toMatch(/can't import "lodash".*@conversationjs\/react/);

        const code = 'import log from "./other.jsonl?raw";\nexport default () => <p>{log.length}</p>;';
        const missing = evaluate(js(code), withSample(`/conversations/${UUID}.jsonl`));
        if (missing.ok) throw new Error('expected an error');
        expect(missing.error.message).toBe(`There's no ./other.jsonl in this preview; it holds conversations/${UUID}.jsonl.`);
    });

    it('asks for a component when the code exports none', () => {
        const result = evaluate(js('export const n = 1;'), new VirtualFiles());
        expect(result).toMatchObject({ ok: false, error: { message: expect.stringMatching(/^Export a component/) } });
    });
});

describe('the preview', () => {
    const files = withSample(`/conversations/${UUID}.jsonl`);
    const good = reactCode({ log: `/conversations/${UUID}.jsonl`, props: { history: 'instant', reducedMotion: 'ignore' } }).code;

    it('keeps the last working preview while the code does not compile, and says why', async () => {
        const { container, rerender } = render(<CodePreview code={good} files={files} delay={0} />);
        await waitFor(() => expect(container.querySelector('.cvj-line.cvj-prompt')).toHaveTextContent(FIRST_PROMPT));
        rerender(<CodePreview code={good.replace('<TranscriptPlayer', '<TranscriptPlayer <')} files={files} delay={0} />);
        await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(/doesn't compile at line \d+, column \d+/));
        expect(screen.getByRole('alert')).toHaveTextContent('The preview shows the last code that worked.');
        expect(container.querySelector('.cvj-terminal')).toBeInTheDocument();
        rerender(<CodePreview code={good} files={files} delay={0} />);
        await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    });

    it('shows an error thrown while rendering in place of the preview', async () => {
        const throwing = 'export default function A() {\n  throw new Error("nope");\n}\n';
        const quiet = console.error;
        console.error = () => {};
        try {
            render(<CodePreview code={throwing} files={files} delay={0} />);
            await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('The code failed: nope'));
        } finally {
            console.error = quiet;
        }
    });
});

describe("the preview's player, driven from the page", () => {
    const log = `/conversations/${UUID}.jsonl`;
    const files = withSample(log);
    const codeFor = (form: 'player' | 'hook', theme: 'dark' | 'light' = 'dark') =>
        reactCode({ form, log, props: { theme, reducedMotion: 'ignore', autoPlay: false } }).code;

    for (const form of ['player', 'hook'] as const)
        it(`reaches the ${form} form's player, and seeking leaves it paused or playing`, async () => {
            const bridge = new PreviewBridge();
            render(<CodePreview code={codeFor(form)} files={files} delay={0} bridge={bridge} />);
            await waitFor(() => expect(bridge.current?.duration).toBeGreaterThan(0));
            act(() => bridge.current!.seek(20_000));
            expect(bridge.current!.position).toBe(20_000);
            expect(bridge.current!.playing).toBe(false);
            act(() => bridge.current!.play());
            act(() => bridge.current!.seek(5_000));
            expect(bridge.current!.playing).toBe(true);
        });

    it("reaches the React 19 code's element, and lets it go when the preview goes", async () => {
        const bridge = new PreviewBridge();
        const code = elementCode({ framework: 'react', log, props: { reducedMotion: 'ignore', autoPlay: false } }).code;
        const { unmount } = render(<CodePreview code={code} files={files} delay={0} bridge={bridge} />);
        await waitFor(() => expect(bridge.current?.duration).toBeGreaterThan(0));
        act(() => bridge.current!.seek(20_000));
        expect(bridge.current!.position).toBe(20_000);
        expect(bridge.current!.playing).toBe(false);
        unmount();
        expect(bridge.current).toBeNull();
    });

    it('resumes a re-run where the reader left it: the same position, paused or playing', async () => {
        const bridge = new PreviewBridge();
        const { rerender, container } = render(<CodePreview code={codeFor('player')} files={files} delay={0} bridge={bridge} />);
        await waitFor(() => expect(bridge.current?.duration).toBeGreaterThan(0));
        act(() => bridge.current!.seek(20_000));
        rerender(<CodePreview code={codeFor('player', 'light')} files={files} delay={0} bridge={bridge} />);
        await waitFor(() => expect(container.querySelector('.cvj-terminal')).toHaveClass('cvj-theme-light'));
        await waitFor(() => expect(bridge.current?.position).toBe(20_000));
        expect(bridge.current!.playing).toBe(false);
    });

    it('starts as the code says after forget (a new log)', async () => {
        const bridge = new PreviewBridge();
        const { rerender } = render(<CodePreview code={codeFor('player')} files={files} delay={0} bridge={bridge} />);
        await waitFor(() => expect(bridge.current?.duration).toBeGreaterThan(0));
        act(() => bridge.current!.seek(20_000));
        bridge.forget();
        rerender(<CodePreview code={codeFor('player', 'light')} files={files} delay={0} bridge={bridge} />);
        await waitFor(() => expect(bridge.current?.position).toBe(0));
    });

    it('has no player to drive when the code shows none', async () => {
        const bridge = new PreviewBridge();
        render(<CodePreview code={'export default () => <p>hello</p>;'} files={files} delay={0} bridge={bridge} />);
        await waitFor(() => expect(screen.getByText('hello')).toBeInTheDocument());
        expect(bridge.current).toBeNull();
    });
});
