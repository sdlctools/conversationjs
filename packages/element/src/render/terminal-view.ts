import { markKey, type Frame, type Line, type MarkRange } from '@conversationjs/core';
import { cx, h } from './dom';
import { FollowOutput } from './follow';
import { lineElement, readableItems, statusElement, type LineToggle } from './lines';

/*
  The terminal, drawn in plain DOM: the React Terminal's markup and behaviour without React (design: docs/design/
  web-component.md). `render(frame)` updates the tree in place: settled lines are kept and only added to (a line
  object that hasn't changed keeps its node), the moving lines, the status line and the prompt are redrawn. It scrolls
  like a terminal, expands a tool call on a click and all of them with Ctrl+O, and gives screen readers the settled
  transcript as a list.
*/

export interface TerminalViewOptions {
    /** The window's title, e.g. "~/app — claude". */
    title?: string;
    /** Rows of transcript shown (default 18). */
    rows?: number;
    /** Let the reader scroll back through the transcript, as in a terminal (default true). */
    scrollback?: boolean;
    /** At most this many lines are kept in the DOM with `scrollback` (default 3000). */
    maxScrollback?: number;
    theme?: 'dark' | 'light';
    /** Draw the window's title bar (default true). */
    chrome?: boolean;
    /** The accessible name of the terminal (default "Claude Code session"). */
    label?: string;
    /** Give screen readers the settled transcript as a list (default true). */
    transcriptForScreenReaders?: boolean;
    /** Claude Code's token count at the bottom right (default true). */
    showTokens?: boolean;
    /** A click on a tool call shows it whole; Ctrl+O all of them (default true). */
    expandable?: boolean;
    /** The terminal's direction (default 'ltr'), as the React Terminal's. */
    dir?: 'ltr' | 'rtl' | 'auto';
}

/** The defaults, the React Terminal's (a test keeps them equal to TERMINAL_DEFAULTS). */
export const TERMINAL_VIEW_DEFAULTS = {
    rows: 18,
    scrollback: true,
    maxScrollback: 3000,
    theme: 'dark',
    chrome: true,
    label: 'Claude Code session',
    transcriptForScreenReaders: true,
    showTokens: true,
    expandable: true,
    dir: 'ltr',
} as const satisfies TerminalViewOptions;

type Resolved = Required<Omit<TerminalViewOptions, 'title'>> & { title: string | undefined };

/** Search matches to draw, and one to bring into view (its block opened, its line scrolled to); a new `seq` asks again. */
export interface ViewSearch {
    marks(key: string): readonly MarkRange[] | undefined;
    reveal?: { line: number; sub?: number; seq: number };
}

interface Shown {
    node: HTMLElement;
    line: Line;
    toggle: LineToggle;
    blinkOn: boolean;
    marks: readonly MarkRange[] | undefined;
}

/** A settled line's key: `c<index>`, and `c<index>x<n>` for a block's full lines; search's `markKey` without the `c`. */
const SETTLED_KEY = /^c(\d+)(?:x(\d+))?$/;

export class TerminalView {
    /** The terminal: a `<figure class="cvj-terminal">`. */
    readonly element: HTMLElement;
    private options: Resolved;
    private frame: Frame | undefined;
    // The parts render() updates.
    private actionsSlot: HTMLElement | null = null;
    private actions: Node[] = [];
    private toolbar: Node | null = null;
    private screen!: HTMLElement;
    private search: ViewSearch | undefined;
    /** The last reveal done (its `seq`). */
    private revealed = 0;
    private scroller!: HTMLElement;
    private lines!: HTMLElement;
    private below!: HTMLElement;
    private prompt!: HTMLElement;
    private readable: HTMLElement | null = null;
    private follow: FollowOutput | null = null;
    private shown = new Map<string, Shown>();
    // What the reader expanded: blocks by id, or all of them (Ctrl+O), each block then flipping back.
    private expanded = new Set<string>();
    private expandAll = false;
    // A restart or a seek back starts a new generation, followed from the bottom.
    private lastCount = 0;
    private readableState: { lines: readonly Line[] | undefined; count: number } = { lines: undefined, count: -1 };

    constructor(
        private readonly doc: Document = document,
        options: TerminalViewOptions = {},
    ) {
        this.options = resolve(options);
        this.element = h(doc, 'figure', null);
        this.build();
    }

    /** Change options; the terminal is rebuilt around the same frame. */
    setOptions(options: TerminalViewOptions): void {
        this.options = resolve(options);
        this.build();
        if (this.frame) this.render(this.frame);
    }

    /** Nodes for the title bar's buttons (the player's play/pause). */
    setActions(nodes: readonly Node[]): void {
        this.actions = [...nodes];
        this.actionsSlot?.replaceChildren(...this.actions);
    }

    /** A bar under the title bar (the player's controls), or none. */
    setToolbar(node: Node | null): void {
        if (this.toolbar === node) return;
        if (this.toolbar?.parentNode === this.element) this.element.removeChild(this.toolbar);
        this.toolbar = node;
        if (node) this.element.insertBefore(node, this.screen);
    }

    /** Search matches to highlight, and one to reveal; undefined for none. */
    setSearch(search: ViewSearch | undefined): void {
        this.search = search;
        if (this.frame) this.render(this.frame);
    }

    /** Whether a settled line (its index in `frame.committed`) is drawn: settled, and within the lines kept. */
    isDrawn(line: number): boolean {
        const frame = this.frame;
        if (!frame) return false;
        return line >= this.fromCommitted(frame) && line < frame.committedCount;
    }

    render(frame: Frame): void {
        const { options, doc } = this;
        const restarted = frame.committedCount < this.lastCount;
        this.lastCount = frame.committedCount;
        this.frame = frame;
        this.element.setAttribute('data-cvj-status', frame.status.kind);

        // A match to reveal inside a collapsed block: open the block first.
        const reveal = this.search?.reveal;
        if (reveal && reveal.seq !== this.revealed && reveal.sub !== undefined && options.expandable) {
            const block = frame.committed[reveal.line]?.block;
            if (block !== undefined && this.expandAll === this.expanded.has(block)) {
                if (this.expandAll) this.expanded.delete(block);
                else this.expanded.add(block);
            }
        }

        // The lines: settled ones kept by key, moving ones redrawn when they change.
        const visible = this.visible(frame);
        const keep = new Map<string, Shown>();
        let previous: Node | null = null;
        for (const { line, key, toggle } of visible) {
            const blinkOn = line.tool?.state === 'running' ? frame.blinkOn : true;
            const settled = this.search ? SETTLED_KEY.exec(key) : null;
            const marks = settled ? this.search!.marks(markKey(Number(settled[1]), settled[2] === undefined ? undefined : Number(settled[2]))) : undefined;
            const old = this.shown.get(key);
            const item =
                old && old.line === line && old.toggle === toggle && old.blinkOn === blinkOn && old.marks === marks
                    ? old
                    : { node: lineElement(doc, line, blinkOn, toggle, options.dir === 'auto' ? 'auto' : undefined, marks), line, toggle, blinkOn, marks };
            if (old && old !== item) old.node.remove();
            const at: ChildNode | null = previous ? previous.nextSibling : this.lines.firstChild;
            if (item.node !== at) this.lines.insertBefore(item.node, at);
            previous = item.node;
            keep.set(key, item);
        }
        for (const [key, item] of this.shown) if (!keep.has(key)) item.node.remove();
        this.shown = keep;

        // The status line, the gap row with the token counter, and the prompt.
        this.below.replaceChildren(
            statusElement(doc, frame),
            h(
                doc,
                'div',
                { class: 'cvj-gap' },
                options.showTokens &&
                    frame.tokens !== undefined &&
                    h(doc, 'span', { class: 'cvj-tokens', 'data-testid': 'cvj-tokens' }, `${frame.tokens} tokens`),
            ),
        );
        this.prompt.replaceChildren(
            h(doc, 'span', { class: 'cvj-gutter' }, '❯'),
            h(
                doc,
                'span',
                { class: 'cvj-input' },
                frame.input,
                h(doc, 'span', { class: 'cvj-cursor', style: frame.cursor ? undefined : 'visibility: hidden;' }, '▌'),
            ),
        );

        this.renderReadable(frame);
        if (restarted) this.follow?.reset();
        else this.follow?.update();
        if (reveal && reveal.seq !== this.revealed) this.scrollToCurrent(reveal.seq);
    }

    /** Scrolls the transcript (not the page) so the current match is in its middle, and stops following. */
    private scrollToCurrent(seq: number): void {
        const mark = this.lines.querySelector<HTMLElement>('.cvj-mark-current');
        if (!mark) return;
        this.revealed = seq;
        if (!this.options.scrollback) return;
        const element = this.scroller;
        const box = element.getBoundingClientRect();
        const at = mark.getBoundingClientRect();
        element.scrollTop += at.top - box.top - (element.clientHeight - at.height) / 2;
        this.follow?.leave();
    }

    destroy(): void {
        this.follow?.destroy();
        this.follow = null;
    }

    // --- building -----------------------------------------------------------------------------------------------

    private build(): void {
        const { doc, options } = this;
        this.follow?.destroy();
        this.shown = new Map();
        const figure = this.element;
        figure.replaceChildren();
        for (const name of [...figure.getAttributeNames()]) figure.removeAttribute(name);
        figure.setAttribute('class', cx('cvj-terminal', `cvj-theme-${options.theme}`));
        figure.style.setProperty('--cvj-rows', String(options.rows));
        figure.setAttribute('aria-label', options.label);

        if (options.chrome) {
            this.actionsSlot = h(doc, 'span', { class: 'cvj-actions' }, this.actions);
            figure.appendChild(
                h(
                    doc,
                    'div',
                    { class: 'cvj-titlebar' },
                    h(doc, 'span', { class: 'cvj-dots', 'aria-hidden': true }, h(doc, 'i', null), h(doc, 'i', null), h(doc, 'i', null)),
                    h(doc, 'span', { class: 'cvj-title', dir: 'ltr' }, options.title ?? ''),
                    this.actionsSlot,
                ),
            );
        } else {
            this.actionsSlot = null;
        }

        this.lines = h(doc, 'div', { class: 'cvj-lines', 'aria-hidden': true });
        // Focusable when it scrolls, so a keyboard can scroll it; screen readers read the list below instead.
        this.scroller = h(
            doc,
            'div',
            options.scrollback
                ? {
                      class: 'cvj-transcript cvj-transcript-scroll',
                      tabindex: 0,
                      role: 'region',
                      'aria-label': `${options.label}: transcript, scrollable`,
                      'aria-keyshortcuts': options.expandable ? 'Control+O' : undefined,
                  }
                : { class: 'cvj-transcript cvj-transcript-fixed', 'aria-hidden': true },
            this.lines,
        );
        this.below = h(doc, 'div', { 'aria-hidden': true });
        this.prompt = h(doc, 'div', { class: 'cvj-prompt', 'aria-hidden': true, dir: options.dir === 'auto' ? 'auto' : undefined });
        if (this.toolbar) figure.appendChild(this.toolbar);
        this.screen = h(doc, 'div', { class: 'cvj-screen', dir: options.dir === 'rtl' ? 'rtl' : 'ltr' }, this.scroller, this.below, this.prompt);
        figure.appendChild(this.screen);

        this.readable = options.transcriptForScreenReaders ? h(doc, 'ol', { class: 'cvj-visually-hidden', lang: 'en' }) : null;
        if (this.readable) figure.appendChild(this.readable);
        this.readableState = { lines: undefined, count: -1 };

        if (options.expandable) {
            this.lines.addEventListener('click', (event) => this.toggleBlock(event));
            this.scroller.addEventListener('keydown', (event) => {
                if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'o') return;
                // The browser's own Ctrl+O (open a file) is taken over only while the terminal has the focus.
                event.preventDefault();
                this.expandAll = !this.expandAll;
                this.expanded = new Set();
                if (this.frame) this.render(this.frame);
            });
        }
        this.follow = options.scrollback ? new FollowOutput(this.scroller) : null;
    }

    // --- what is shown --------------------------------------------------------------------------------------------

    /** The lines to draw, with their keys and toggles: the React Terminal's algorithm. */
    /** The first settled line drawn: without scrollback only the last `rows` lines can be visible (each is at least a row). */
    private fromCommitted(frame: Frame): number {
        const keep = this.options.scrollback ? this.options.maxScrollback : this.options.rows;
        return Math.max(0, frame.committedCount - Math.max(0, keep - frame.transient.length));
    }

    private visible(frame: Frame): { line: Line; key: string; toggle?: LineToggle }[] {
        const { options } = this;
        const committedCount = frame.committedCount;
        const fromCommitted = this.fromCommitted(frame);
        const shown = (block: string) => this.expandAll !== this.expanded.has(block);
        const visible: { line: Line; key: string; toggle?: LineToggle }[] = [];
        // A block's lines come together: its first line says whether it can grow, the rest follow.
        let block: { id: string; state: LineToggle } | undefined;
        const add = (line: Line, key: string) => {
            if (!options.expandable || !line.block) {
                block = undefined;
                visible.push({ line, key });
                return;
            }
            if (line.expand) {
                if (shown(line.block)) {
                    block = { id: line.block, state: 'collapse' };
                    line.expand().forEach((full, index) => visible.push({ line: full, key: `${key}x${index}`, toggle: index === 0 ? 'collapse' : undefined }));
                } else {
                    block = { id: line.block, state: 'expand' };
                    visible.push({ line, key, toggle: 'expand' });
                }
                return;
            }
            if (block?.id !== line.block) block = { id: line.block, state: undefined };
            if (block.state === 'collapse') return; // its full lines are already drawn
            visible.push({ line, key, toggle: block.state === 'expand' && line.kind === 'more' ? 'expand' : undefined });
        };
        for (let index = fromCommitted; index < committedCount; index += 1) add(frame.committed[index]!, `c${index}`);
        frame.transient.forEach((line, index) => add(line, `t${index}`));
        return visible;
    }

    private toggleBlock(event: MouseEvent): void {
        // A click that ends a text selection is for copying, not for toggling.
        if (this.doc.getSelection?.()?.toString()) return;
        const block = (event.target as HTMLElement).closest<HTMLElement>('[data-block]')?.dataset.block;
        if (!block) return;
        if (this.expanded.has(block)) this.expanded.delete(block);
        else this.expanded.add(block);
        if (this.frame) this.render(this.frame);
    }

    /** The screen-reader list: redrawn when the settled lines change (not on every frame). */
    private renderReadable(frame: Frame): void {
        const list = this.readable;
        if (!list) return;
        const state = this.readableState;
        if (state.lines === frame.committed && state.count === frame.committedCount) return;
        const items = readableItems(frame.committed, frame.committedCount);
        list.replaceChildren(...items.map((item) => h(this.doc, 'li', null, item)));
        this.readableState = { lines: frame.committed, count: frame.committedCount };
    }
}

const resolve = (options: TerminalViewOptions): Resolved => ({
    ...TERMINAL_VIEW_DEFAULTS,
    ...Object.fromEntries(Object.entries(options).filter(([, value]) => value !== undefined)),
    title: options.title,
});
