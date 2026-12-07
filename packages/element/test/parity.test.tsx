import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
    Player,
    scriptToJsonl,
    TERMINAL_DEFAULTS,
    Terminal,
    TranscriptPlayer,
    TranscriptSearch,
    type Frame,
    type PlayerOptions,
    type TerminalProps,
    type TranscriptPlayerControls,
} from '@conversationjs/react';
import { ConversationPlayerElement, TERMINAL_VIEW_DEFAULTS, TerminalView, type TerminalViewOptions } from '../src/index';

/*
  The two renderers draw the same DOM: the React Terminal and the element's TerminalView are given the same frames,
  and their trees are compared, normalised only where the DOM allows two spellings of one thing (attribute order,
  inline style spacing, adjacent text nodes). The design keeps them separate until a decision to merge them
  (docs/design/web-component.md, decision 2); this test is what keeps them one.
*/

const SAMPLE = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');

/** A session with what the sample lacks: Arabic and mixed text, a long output to expand, an error, thinking. */
const MIXED = scriptToJsonl({
    cwd: '/work/app',
    turns: [
        {
            prompt: 'أضف إعادة المحاولة إلى مهمة الاستيراد، مع اختبار',
            steps: [
                { think: 'The job is in src/jobs; read it first.' },
                { say: 'سأقرأ الملف أولاً. Then **run** the `tests`.' },
                { tool: 'Bash', input: { command: 'npm test' }, result: Array.from({ length: 30 }, (_, i) => `ok ${i + 1} - case ${i + 1}`).join('\n') },
                { tool: 'Bash', input: { command: 'npm run lint' }, result: 'error: 2 problems', error: true },
                { say: 'Done: مرحبا 🚀 and 漢字.' },
            ],
        },
    ],
});

/** A DOM tree as text, in one spelling: attributes sorted, styles parsed, adjacent text joined. */
function canonical(node: Node, indent = ''): string {
    if (node.nodeType === 3) return `${indent}"${node.textContent}"`;
    const element = node as Element;
    const attributes = element
        .getAttributeNames()
        // React leaves an emptied style attribute behind; it means what no attribute means.
        .filter((name) => !(name === 'style' && element.getAttribute(name)!.trim() === ''))
        .sort()
        .map((name) => {
            let value = element.getAttribute(name)!;
            if (name === 'style')
                value = value
                    .split(';')
                    .map((part) => part.trim().replace(/\s*:\s*/, ':'))
                    .filter(Boolean)
                    .sort()
                    .join(';');
            return ` ${name}="${value}"`;
        })
        .join('');
    const children: string[] = [];
    let text = '';
    for (const child of element.childNodes) {
        if (child.nodeType === 3) {
            text += child.textContent;
            continue;
        }
        if (child.nodeType !== 1) continue;
        if (text) children.push(`${indent}  "${text}"`);
        text = '';
        children.push(canonical(child, `${indent}  `));
    }
    if (text) children.push(`${indent}  "${text}"`);
    const tag = element.tagName.toLowerCase();
    return children.length ? `${indent}<${tag}${attributes}>\n${children.join('\n')}\n${indent}</${tag}>` : `${indent}<${tag}${attributes}></${tag}>`;
}

/** Frames every `step` ms through a log, played (not sought, as a reader's player advances), and its end. */
function frames(jsonl: string, step: number, options: PlayerOptions = {}): Frame[] {
    const player = new Player({ ...options, loop: false });
    player.write(jsonl);
    player.end();
    const out: Frame[] = [player.frame()];
    while (!player.isFinished) {
        player.advance(step);
        out.push(player.frame());
    }
    return out;
}

/** Both renderers, side by side, with the same options. */
function pair(options: TerminalViewOptions) {
    const view = new TerminalView(document, options);
    document.body.appendChild(view.element);
    let reactRoot: HTMLElement | undefined;
    let rerender: ((frame: Frame) => void) | undefined;
    const draw = (frame: Frame) => {
        view.render(frame);
        const element = <Terminal frame={frame} {...(options as Omit<TerminalProps, 'frame'>)} />;
        if (!rerender) {
            const result = render(element);
            reactRoot = result.container;
            rerender = (next) => result.rerender(<Terminal frame={next} {...(options as Omit<TerminalProps, 'frame'>)} />);
        } else act(() => rerender!(frame));
    };
    const react = () => canonical(reactRoot!.querySelector('.cvj-terminal')!);
    const plain = () => canonical(view.element);
    return { view, draw, react, plain, reactRoot: () => reactRoot! };
}

describe('TerminalView draws what the React Terminal draws', () => {
    it('has the same defaults', () => {
        expect(TERMINAL_VIEW_DEFAULTS).toEqual(TERMINAL_DEFAULTS);
    });

    const OPTIONS: [string, TerminalViewOptions][] = [
        ['the defaults, with a title', { title: '~/stepline — claude' }],
        ['light, 10 rows, no scrollback', { theme: 'light', rows: 10, scrollback: false }],
        ['no title bar, no token counter, not expandable', { chrome: false, showTokens: false, expandable: false }],
        ['right to left', { dir: 'rtl', title: 'جلسة' }],
        ['line by line', { dir: 'auto' }],
        ['no screen-reader list, a label', { transcriptForScreenReaders: false, label: 'A session' }],
    ];

    for (const [name, options] of OPTIONS)
        for (const [log, jsonl, step, playerOptions] of [
            ['the sample', SAMPLE, 400, {}],
            ['a mixed session', MIXED, 300, { showThinking: true }],
        ] as const)
            it(`${log}: ${name}`, () => {
                const { draw, react, plain } = pair(options);
                for (const frame of frames(jsonl, step, playerOptions)) {
                    draw(frame);
                    expect(plain()).toBe(react());
                }
            });

    it('expands a tool call on a click, and all of them with Ctrl+O, as React does', () => {
        const { view, draw, react, plain, reactRoot } = pair({});
        const end = frames(MIXED, 100_000, { showThinking: true }).at(-1)!;
        draw(end);
        expect(plain()).toBe(react());

        const toggle = (root: Element) => root.querySelector<HTMLElement>('.cvj-toggle')!;
        expect(toggle(view.element)).not.toBeNull();
        toggle(view.element).click();
        act(() => fireEvent.click(toggle(reactRoot())));
        expect(plain()).toBe(react());
        expect(view.element.querySelector('.cvj-expanded')).not.toBeNull();

        const ctrlO = { key: 'o', ctrlKey: true, bubbles: true };
        view.element.querySelector('.cvj-transcript')!.dispatchEvent(new KeyboardEvent('keydown', ctrlO));
        act(() => fireEvent.keyDown(reactRoot().querySelector('.cvj-transcript')!, ctrlO));
        expect(plain()).toBe(react());
    });

    it('keeps the nodes of settled lines from frame to frame', () => {
        const view = new TerminalView(document, {});
        const all = frames(SAMPLE, 500);
        view.render(all[20]!);
        const first = view.element.querySelector('.cvj-lines')!.firstElementChild;
        view.render(all[21]!);
        expect(view.element.querySelector('.cvj-lines')!.firstElementChild).toBe(first);
    });
});

describe('search marks and the controls bar, as React draws them', () => {
    it('marks the same matches, the current one too, and reveals a match inside a collapsed block', () => {
        const end = frames(MIXED, 100_000, { showThinking: true }).at(-1)!;
        const player = new Player({ showThinking: true, loop: false });
        player.write(MIXED);
        player.end();
        const search = new TranscriptSearch(player);
        search.set({ query: 'case 2' });
        const match = search.step(1)!;
        expect(match.sub).toBeDefined();
        const reveal = { line: match.line, sub: match.sub, seq: 1 };
        const view = new TerminalView(document, {});
        document.body.appendChild(view.element);
        view.setSearch({ marks: (key) => search.marks(key), reveal });
        view.render(end);
        const { container } = render(<Terminal frame={end} search={{ marks: (key) => search.marks(key), reveal, version: 1 }} />);
        expect(view.element.querySelector('.cvj-mark-current')).toHaveTextContent('case 2');
        expect(canonical(view.element)).toBe(canonical(container.querySelector('.cvj-terminal')!));
    });

    it('draws the same bar', async () => {
        const controls = { current: null as TranscriptPlayerControls | null };
        const { container } = render(<TranscriptPlayer ref={controls} source={MIXED} autoPlay={false} showControls />);
        act(() => fireEvent.click(container.querySelector('[aria-label="Controls"]')!));
        const element = document.createElement('conversation-player') as ConversationPlayerElement;
        element.setAttribute('show-controls', '');
        element.setAttribute('autoplay', 'false');
        element.log = MIXED;
        document.body.appendChild(element);
        await new Promise((done) => setTimeout(done, 0));
        element.shadowRoot!.querySelector<HTMLElement>('[aria-label="Controls"]')!.click();
        // The ids differ by design (each made unique its own way), and React mirrors a controlled field's value into an
        // attribute; the rest is one markup.
        const bar = (root: ParentNode) =>
            canonical(root.querySelector('.cvj-controls')!)
                .replace(/ id="[^"]*"/, '')
                .replace(/ value=""/, '');
        const actions = (root: ParentNode) => canonical(root.querySelector('.cvj-actions')!).replace(/ aria-controls="[^"]*"/, '');
        expect(bar(element.shadowRoot!)).toBe(bar(container));
        expect(actions(element.shadowRoot!)).toBe(actions(container));
    });
});
