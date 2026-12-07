import { TranscriptSearch, type Player, type SearchScope } from '@conversationjs/core';
import { h } from './render/dom';
import type { ViewSearch } from './render/terminal-view';

/*
  The player's controls for <conversation-player> (docs/design/player-controls.md): the bar under the title bar,
  for now search, over core's TranscriptSearch. The same markup as the React ControlsBar
  (packages/react/src/ControlsBar.tsx), so one stylesheet serves both. The element gives it the player and the ways
  to move the playback; it gives the view the marks and the match to reveal.
*/

export interface ControlsHost {
    /** The player being shown (null before a source). */
    player(): Player | null;
    /** The terminal's `expandable`. */
    expandable(): boolean;
    /** Whether a settled line is drawn now. */
    isDrawn(line: number): boolean;
    pause(): void;
    seek(ms: number): void;
    /** The marks changed (or the bar closed: undefined). */
    show(search: ViewSearch | undefined): void;
    /** The bar closed (× or Escape): the focus goes back to the ⋯ button. */
    closed(): void;
}

const SVG = 'http://www.w3.org/2000/svg';
const strokeIcon = (doc: Document, d: string): SVGElement => {
    const svg = doc.createElementNS(SVG, 'svg');
    for (const [name, value] of Object.entries({ viewBox: '0 0 16 16', width: '14', height: '14', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
    const path = doc.createElementNS(SVG, 'path');
    for (const [name, value] of Object.entries({ d, fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6' })) path.setAttribute(name, value);
    svg.appendChild(path);
    return svg;
};

/** How long typing waits before searching, in ms. */
const DELAY = 150;

/** The count beside the field: "3 of 12", "12 matches", "No matches", or the pattern's error (as the React bar's). */
const countText = (search: TranscriptSearch, query: string): string => {
    if (search.error) return search.error;
    if (!query) return '';
    if (!search.matches.length) return 'No matches';
    const total = `${search.matches.length.toLocaleString('en')}${search.truncated ? '+' : ''}`;
    return search.current === undefined ? `${total} ${search.matches.length === 1 ? 'match' : 'matches'}` : `${search.current + 1} of ${total}`;
};

export class ControlsBar {
    readonly element: HTMLElement;
    private readonly field: HTMLInputElement;
    private readonly count: HTMLElement;
    private readonly status: HTMLElement;
    private readonly previous: HTMLButtonElement;
    private readonly next: HTMLButtonElement;
    private readonly scopeButtons: Record<SearchScope, HTMLButtonElement>;
    private readonly toggles: Record<'matchCase' | 'wholeWord' | 'regex', HTMLButtonElement>;

    private search: TranscriptSearch | null = null;
    private searchPlayer: Player | null = null;
    private searchExpandable = true;
    private query = '';
    private scope: SearchScope = 'everything';
    private options = { matchCase: false, wholeWord: false, regex: false };
    private timer: ReturnType<typeof setTimeout> | undefined;
    private reveal: ViewSearch['reveal'];
    /** Only ever grows: a new search clears the reveal, and its first match must not look like one already revealed. */
    private revealSeq = 0;

    constructor(
        private readonly doc: Document,
        id: string,
        private readonly host: ControlsHost,
    ) {
        const button = (attributes: Record<string, string | boolean | undefined>, ...children: (Node | string)[]) =>
            h(doc, 'button', { type: 'button', class: 'cvj-button', ...attributes }, ...children) as HTMLButtonElement;
        const toggle = (label: string, text: string, className?: string) =>
            button({ 'aria-pressed': 'false', 'aria-label': label, title: label }, h(doc, 'span', { class: className, 'aria-hidden': true }, text));

        this.scopeButtons = {
            messages: button({ 'aria-pressed': 'false' }, 'Messages'),
            everything: button({ 'aria-pressed': 'true' }, 'Everything'),
        };
        this.field = h(doc, 'input', {
            class: 'cvj-controls-field',
            type: 'search',
            dir: 'auto',
            placeholder: 'Search the session',
            'aria-label': 'Search the session',
            'aria-keyshortcuts': 'Enter Shift+Enter Escape',
            spellcheck: 'false',
            autocomplete: 'off',
        }) as HTMLInputElement;
        this.toggles = {
            matchCase: toggle('Match case', 'Aa'),
            wholeWord: toggle('Whole word', 'ab', 'cvj-toggle-word'),
            regex: toggle('Regular expression', '.*'),
        };
        this.count = h(doc, 'span', { class: 'cvj-controls-count', 'aria-hidden': true });
        this.status = h(doc, 'span', { class: 'cvj-visually-hidden', role: 'status' });
        this.previous = button(
            { 'aria-label': 'Previous match', title: 'Previous match (Shift+Enter)', disabled: true },
            strokeIcon(doc, 'M3.5 10.5 8 6l4.5 4.5'),
        );
        this.next = button({ 'aria-label': 'Next match', title: 'Next match (Enter)', disabled: true }, strokeIcon(doc, 'M3.5 5.5 8 10l4.5-4.5'));
        const close = button({ 'aria-label': 'Close the controls', title: 'Close (Escape)' }, strokeIcon(doc, 'M4 4l8 8M12 4l-8 8'));

        this.element = h(
            doc,
            'div',
            { id, class: 'cvj-controls', role: 'search', 'aria-label': 'Search the session' },
            h(doc, 'span', { class: 'cvj-controls-group', role: 'group', 'aria-label': 'Search in' }, this.scopeButtons.messages, this.scopeButtons.everything),
            this.field,
            h(doc, 'span', { class: 'cvj-controls-group' }, this.toggles.matchCase, this.toggles.wholeWord, this.toggles.regex),
            this.count,
            this.status,
            h(doc, 'span', { class: 'cvj-controls-group' }, this.previous, this.next, close),
        );

        for (const scope of ['messages', 'everything'] as const) this.scopeButtons[scope].addEventListener('click', () => this.setScope(scope));
        for (const name of ['matchCase', 'wholeWord', 'regex'] as const) {
            this.toggles[name].addEventListener('click', () => {
                this.options[name] = !this.options[name];
                this.toggles[name].setAttribute('aria-pressed', String(this.options[name]));
                this.run();
            });
        }
        this.field.addEventListener('input', () => {
            this.query = this.field.value;
            clearTimeout(this.timer);
            if (this.query) this.timer = setTimeout(() => this.run(), DELAY);
            else this.run();
        });
        this.field.addEventListener('keydown', (event) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            this.go(event.shiftKey ? -1 : 1);
        });
        this.element.addEventListener('keydown', (event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            event.stopPropagation();
            this.host.closed();
        });
        this.previous.addEventListener('click', () => this.go(-1));
        this.next.addEventListener('click', () => this.go(1));
        close.addEventListener('click', () => this.host.closed());
    }

    /** The field takes the focus, its text selected (the bar opened, or Ctrl+F again). */
    focus(): void {
        this.field.focus();
        this.field.select();
    }

    /** The player (or the terminal's `expandable`) may have changed, or the log grown: search again or further. */
    update(): void {
        const player = this.host.player();
        const expandable = this.host.expandable();
        if (player !== this.searchPlayer || expandable !== this.searchExpandable) {
            this.searchPlayer = player;
            this.searchExpandable = expandable;
            this.search = player ? new TranscriptSearch(player, { expandable }) : null;
            this.run();
            return;
        }
        if (this.search?.refresh()) this.draw();
    }

    destroy(): void {
        clearTimeout(this.timer);
    }

    private setScope(scope: SearchScope): void {
        this.scope = scope;
        this.scopeButtons.messages.setAttribute('aria-pressed', String(scope === 'messages'));
        this.scopeButtons.everything.setAttribute('aria-pressed', String(scope === 'everything'));
        this.run();
    }

    /** Search again with the bar's query and options. */
    private run(): void {
        clearTimeout(this.timer);
        this.reveal = undefined;
        this.search?.set({ query: this.query, scope: this.scope, ...this.options });
        this.draw();
        this.status.textContent = this.search ? countText(this.search, this.query) : '';
    }

    private go(direction: 1 | -1): void {
        const search = this.search;
        const match = search?.step(direction);
        if (!search || !match) return;
        this.host.pause();
        if (!this.host.isDrawn(match.line)) this.host.seek(match.at);
        this.revealSeq += 1;
        this.reveal = { line: match.line, sub: match.sub, seq: this.revealSeq };
        this.draw();
        this.status.textContent = `${countText(search, this.query)}: ${search.lineText(match)}`;
    }

    /** The count, the arrows, the field's state, and the marks in the view. */
    private draw(): void {
        const search = this.search;
        const text = search ? countText(search, this.query) : '';
        this.count.textContent = text;
        this.count.className = search?.error ? 'cvj-controls-count cvj-controls-count-error' : 'cvj-controls-count';
        if (search?.error) this.field.setAttribute('aria-invalid', 'true');
        else this.field.removeAttribute('aria-invalid');
        const none = !search?.matches.length;
        this.previous.disabled = none;
        this.next.disabled = none;
        const reveal = this.reveal;
        // A new object each time, so the view sees the marks changed.
        this.host.show(search ? { marks: (key) => search.marks(key), reveal } : undefined);
    }
}
