import { fromUrl, TranscriptClient, type HistoryMode, type Player, type SessionMeta, type TranscriptSource } from '@conversationjs/core';
import terminalCss from '../../core/src/terminal.css?raw';
import { ControlsBar } from './controls';
import { Playback, type PlaybackOptions, type PlaybackStatus } from './playback';
import { h } from './render/dom';
import { TerminalView, type TerminalViewOptions } from './render/terminal-view';

/*
  <conversation-player>: a Claude Code session replayed as a terminal, for any framework or plain HTML
  (docs/design/web-component.md). Options are attributes; it's controlled as a media element is, by methods
  (play, pause, seek…), properties (position, duration, playing…) and events (play, pause, timeupdate, ended,
  loadeddata, error). Inside a shadow root: the terminal (TerminalView, the React Terminal's DOM) with core's
  stylesheet, driven by Playback, and a play/pause button in its title bar, as TranscriptPlayer has. With
  `show-controls`, a ⋯ button beside it opens the controls: for now, search (docs/design/player-controls.md).

    <conversation-player src="/conversations/0f3c….jsonl" theme="light" start-at="28000" loop></conversation-player>

  The window's title is `window-title`: `title` is HTML's own (a tooltip over the whole element). `dir` is HTML's
  own too, and means here what it means on the React Terminal.
*/

/** The attributes it reads. */
export const ATTRIBUTES = [
    'src',
    'follow',
    'server',
    'session',
    'window-title',
    'theme',
    'rows',
    'dir',
    'label',
    'chrome',
    'scrollback',
    'show-tokens',
    'expandable',
    'speed',
    'history',
    'start-at',
    'loop',
    'show-thinking',
    'show-restart',
    'show-controls',
    'autoplay',
    'reduced-motion',
    'play-label',
    'pause-label',
    'restart-label',
    'controls-label',
] as const;

/** On unless the attribute says "false". */
const ON_BY_DEFAULT = ['chrome', 'scrollback', 'show-tokens', 'expandable', 'autoplay'] as const;
/** Off unless present (and not "false"). */
const OFF_BY_DEFAULT = ['follow', 'loop', 'show-thinking', 'show-restart', 'show-controls'] as const;

const ICONS = {
    play: 'M4 2.5v11l9-5.5z',
    pause: 'M4 2.5h3v11H4zM9 2.5h3v11H9z',
    restart: 'M8 3a5 5 0 1 1-4.9 6h1.6A3.5 3.5 0 1 0 8 4.5V7L4.5 3.75 8 .5z',
    more: 'M1.5 8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M6.5 8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M11.5 8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0',
};

/** Ids for the controls bars, unique in the page (aria-controls points into the same shadow root). */
let barCount = 0;

const SVG = 'http://www.w3.org/2000/svg';
const icon = (doc: Document, d: string): SVGElement => {
    const svg = doc.createElementNS(SVG, 'svg');
    for (const [name, value] of Object.entries({ viewBox: '0 0 16 16', width: '14', height: '14', 'aria-hidden': 'true' })) svg.setAttribute(name, value);
    const path = doc.createElementNS(SVG, 'path');
    path.setAttribute('d', d);
    path.setAttribute('fill', 'currentColor');
    svg.appendChild(path);
    return svg;
};

const HOST_CSS = ':host { display: block; } :host([hidden]) { display: none; }';

/** The stylesheet, made once and shared by every element where the browser can adopt it. */
let sharedSheet: CSSStyleSheet | null | undefined;
const sheet = (): CSSStyleSheet | null => {
    if (sharedSheet !== undefined) return sharedSheet;
    try {
        sharedSheet = new CSSStyleSheet();
        sharedSheet.replaceSync(`${HOST_CSS}\n${terminalCss}`);
    } catch {
        sharedSheet = null;
    }
    return sharedSheet;
};

/** Properties a framework may set before the element is defined. */
const UPGRADED = [
    'source',
    'log',
    'client',
    'src',
    'server',
    'session',
    'windowTitle',
    'theme',
    'rows',
    'speed',
    'startAt',
    'history',
    'loop',
    'autoplay',
    'position',
] as const;

/** HTMLElement where there is one; a stand-in during server rendering, so importing never throws. */
const Base = (typeof HTMLElement === 'undefined' ? class {} : HTMLElement) as typeof HTMLElement;

/** How often `timeupdate` fires while playing, at most (as media elements do, about 4 times a second). */
const TIME_UPDATE_MS = 250;

export class ConversationPlayerElement extends Base {
    static get observedAttributes(): readonly string[] {
        return ATTRIBUTES;
    }

    private view: TerminalView | null = null;
    private playback: Playback | null = null;
    private unsubscribe: (() => void) | null = null;
    private ownClient: TranscriptClient | null = null;
    private clientListener: (() => void) | null = null;
    private sourceKey: string | undefined;
    private explicitSource: TranscriptSource | null = null;
    private explicitLog: string | null = null;
    private givenClient: TranscriptClient | null = null;
    private scheduled = false;
    private lastStatus: PlaybackStatus = 'idle';
    private lastPlaying = false;
    private lastTimeUpdate = 0;
    private loaded = false;
    private bar: ControlsBar | null = null;
    private barOpen = false;
    private moreButton: HTMLButtonElement | null = null;

    constructor() {
        super();
        const root = this.attachShadow({ mode: 'open' });
        const adopted = sheet();
        if (adopted) root.adoptedStyleSheets = [adopted];
        else root.appendChild(h(this.ownerDocument, 'style', null, `${HOST_CSS}\n${terminalCss}`));
    }

    // --- lifecycle -------------------------------------------------------------------------------------------------

    connectedCallback(): void {
        // A property set before the element was defined sits on the instance, hiding the class's: pass it on.
        for (const name of UPGRADED) {
            if (!Object.prototype.hasOwnProperty.call(this, name)) continue;
            const value = (this as Record<string, unknown>)[name];
            delete (this as Record<string, unknown>)[name];
            (this as Record<string, unknown>)[name] = value;
        }
        if (!this.playback) this.setUp();
        this.apply();
    }

    disconnectedCallback(): void {
        // A move (taken out and put back in the same task) keeps everything; a removal lets it all go.
        queueMicrotask(() => {
            if (!this.isConnected) this.tearDown();
        });
    }

    attributeChangedCallback(): void {
        // Several attributes often change together: apply them once.
        if (this.scheduled || !this.playback) return;
        this.scheduled = true;
        queueMicrotask(() => {
            this.scheduled = false;
            this.apply();
        });
    }

    // --- the session -----------------------------------------------------------------------------------------------

    /** The session as any source core can make (`fromFile`, `fromEventSource`…); it wins over `log`, `server` and `src`. */
    get source(): TranscriptSource | null {
        return this.explicitSource;
    }
    set source(source: TranscriptSource | null) {
        this.explicitSource = source;
        this.attributeChangedCallback();
    }

    /** The session as a log's text; it wins over `server` and `src`. */
    get log(): string | null {
        return this.explicitLog;
    }
    set log(text: string | null) {
        this.explicitLog = text;
        this.attributeChangedCallback();
    }

    /** A client for live sessions, shared with others; without one, `server` makes its own. */
    get client(): TranscriptClient | null {
        return this.givenClient;
    }
    set client(client: TranscriptClient | null) {
        this.givenClient = client;
        this.attributeChangedCallback();
    }

    // --- controls, as a media element's ----------------------------------------------------------------------------

    play(): void {
        this.playback?.play();
    }
    pause(): void {
        this.playback?.pause();
    }
    toggle(): void {
        this.playback?.toggle();
    }
    restart(): void {
        this.playback?.restart();
    }
    /** Jump to `ms` of playback; playing or paused stays as it was. */
    seek(ms: number): void {
        this.playback?.seek(ms);
    }
    skipToEnd(): void {
        this.playback?.skipToEnd();
    }

    /** Where the replay is, in ms of playback. Setting it seeks. */
    get position(): number {
        return this.playback?.position ?? 0;
    }
    set position(ms: number) {
        if (typeof ms === 'number') this.seek(ms);
    }
    get duration(): number {
        return this.playback?.duration ?? 0;
    }
    get playing(): boolean {
        return this.playback?.playing ?? false;
    }
    get paused(): boolean {
        return !this.playing;
    }
    get status(): PlaybackStatus {
        return this.playback?.status ?? 'idle';
    }
    get meta(): SessionMeta {
        return this.playback?.meta ?? {};
    }
    get error(): unknown {
        return this.playback?.error;
    }
    /** The source follows a live log. */
    /** The core Player, for what the element doesn't surface (null before a source). */
    get player(): Player | null {
        return this.playback?.player ?? null;
    }

    /**
     * How `src` is read: `fromUrl` by default. Override it in a subclass to read differently (headers for a private
     * log, a cache, the files a page already holds).
     */
    protected sourceForUrl(url: string, follow: boolean): TranscriptSource {
        return fromUrl(url, { follow });
    }

    get live(): boolean {
        return this.playback?.live ?? false;
    }

    // --- the attributes as properties ------------------------------------------------------------------------------

    get src(): string {
        return this.getAttribute('src') ?? '';
    }
    set src(value: string | null | undefined) {
        this.reflect('src', value);
    }
    get server(): string {
        return this.getAttribute('server') ?? '';
    }
    set server(value: string | null | undefined) {
        this.reflect('server', value);
    }
    get session(): string {
        return this.getAttribute('session') ?? '';
    }
    set session(value: string | null | undefined) {
        this.reflect('session', value);
    }
    get theme(): 'dark' | 'light' {
        return this.getAttribute('theme') === 'light' ? 'light' : 'dark';
    }
    set theme(value: 'dark' | 'light' | null | undefined) {
        this.reflect('theme', value);
    }
    get rows(): number {
        return this.number('rows') ?? 18;
    }
    set rows(value: number | null | undefined) {
        this.reflect('rows', value);
    }
    get windowTitle(): string {
        return this.getAttribute('window-title') ?? '';
    }
    set windowTitle(value: string | null | undefined) {
        this.reflect('window-title', value);
    }
    get speed(): number {
        return this.number('speed') ?? 1;
    }
    set speed(value: number | null | undefined) {
        this.reflect('speed', value);
    }
    get startAt(): number {
        return this.number('start-at') ?? 0;
    }
    set startAt(value: number | null | undefined) {
        this.reflect('start-at', value);
    }
    get history(): HistoryMode {
        return this.historyMode();
    }
    set history(value: HistoryMode | null | undefined) {
        this.reflect('history', value);
    }
    get loop(): boolean {
        return this.flag('loop');
    }
    set loop(value: boolean | string | null | undefined) {
        this.setFlag('loop', value);
    }
    get autoplay(): boolean {
        return this.flag('autoplay');
    }
    set autoplay(value: boolean | string | null | undefined) {
        this.setFlag('autoplay', value);
    }

    // --- inside ----------------------------------------------------------------------------------------------------

    private setUp(): void {
        const options = this.viewOptions();
        this.viewKey = JSON.stringify(options);
        const view = new TerminalView(this.ownerDocument, options);
        view.element.setAttribute('part', 'terminal');
        this.shadowRoot!.appendChild(view.element);
        const playback = new Playback(this.playbackOptions());
        this.view = view;
        this.playback = playback;
        this.unsubscribe = playback.subscribe((change) => {
            if (change === 'frame') view.render(playback.frame);
            this.bar?.update();
            this.stateChanged();
        });
        view.render(playback.frame);
        // Ctrl+F (Cmd+F) inside the player opens its search; outside it, the browser's own find works as usual.
        view.element.addEventListener('keydown', (event) => {
            if (!this.flag('show-controls') || !(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f') return;
            event.preventDefault();
            this.openBar();
        });
    }

    // --- the controls ----------------------------------------------------------------------------------------------

    private controlsBar(): ControlsBar {
        if (this.bar) return this.bar;
        barCount += 1;
        this.bar = new ControlsBar(this.ownerDocument, `cvj-controls-${barCount}`, {
            player: () => this.playback?.player ?? null,
            expandable: () => this.flag('expandable'),
            isDrawn: (line) => this.view?.isDrawn(line) ?? false,
            pause: () => this.pause(),
            seek: (ms) => this.seek(ms),
            show: (search) => this.view?.setSearch(this.barOpen ? search : undefined),
            closed: () => {
                this.closeBar();
                this.moreButton?.focus();
            },
        });
        return this.bar;
    }

    private openBar(): void {
        const bar = this.controlsBar();
        if (!this.barOpen) {
            this.barOpen = true;
            this.view?.setToolbar(bar.element);
            this.updateButtons();
        }
        bar.update();
        bar.focus();
    }

    private closeBar(): void {
        if (!this.barOpen) return;
        this.barOpen = false;
        this.view?.setToolbar(null);
        this.view?.setSearch(undefined);
        this.updateButtons();
    }

    private tearDown(): void {
        this.closeBar();
        this.bar?.destroy();
        this.bar = null;
        this.unsubscribe?.();
        this.playback?.destroy();
        this.view?.destroy();
        this.view?.element.remove();
        this.closeClient();
        this.view = null;
        this.playback = null;
        this.unsubscribe = null;
        this.sourceKey = undefined;
        this.viewKey = undefined;
        this.loaded = false;
    }

    /** Reads the attributes into the view and the playback, and (re)opens the source if it changed. */
    private apply(): void {
        const { view, playback } = this;
        if (!view || !playback) return;
        // Rebuilt only when its own options change (a rebuild forgets the scroll position and what was expanded).
        const options = this.viewOptions();
        const key = JSON.stringify(options);
        if (key !== this.viewKey) {
            this.viewKey = key;
            view.setOptions(options);
            view.element.setAttribute('part', 'terminal');
        }
        playback.setOptions(this.playbackOptions());
        this.updateButtons();
        this.openSource();
    }

    private viewOptions(): TerminalViewOptions {
        const dir = this.getAttribute('dir');
        return {
            title: this.getAttribute('window-title') ?? undefined,
            theme: this.theme,
            rows: this.number('rows'),
            dir: dir === 'rtl' || dir === 'auto' ? dir : undefined,
            label: this.getAttribute('label') ?? undefined,
            chrome: this.flag('chrome'),
            scrollback: this.flag('scrollback'),
            showTokens: this.flag('show-tokens'),
            expandable: this.flag('expandable'),
        };
    }

    private playbackOptions(): PlaybackOptions {
        return {
            speed: this.number('speed'),
            history: this.hasAttribute('history') ? this.historyMode() : undefined,
            startAt: this.number('start-at'),
            loop: this.flag('loop'),
            showThinking: this.flag('show-thinking'),
            autoPlay: this.flag('autoplay'),
            reducedMotion: this.getAttribute('reduced-motion') === 'ignore' ? 'ignore' : 'respect',
        };
    }

    /** The source, by precedence: `source`, `log`, a live session (`server`/`client`), `src`. Reopened only when it changed. */
    private openSource(): void {
        const playback = this.playback!;
        const server = this.getAttribute('server');
        const session = this.getAttribute('session') ?? '';
        const src = this.getAttribute('src');
        const key = this.explicitSource
            ? 'source'
            : this.explicitLog !== null
              ? `log:${this.explicitLog.length}:${this.explicitLog.slice(0, 64)}`
              : this.givenClient || server
                ? `live:${server}:${session}`
                : src
                  ? `src:${src}:${this.flag('follow')}`
                  : 'none';
        // An explicit source or log reopens on every assignment (a new object, or new text); the others when they change.
        const sameExplicit = key === 'source' ? this.lastExplicit === this.explicitSource : key.startsWith('log:') ? this.lastLog === this.explicitLog : true;
        if (key === this.sourceKey && sameExplicit && !(key.startsWith('live:') && this.givenClient !== this.lastClient)) return;
        this.sourceKey = key;
        this.lastExplicit = this.explicitSource;
        this.lastLog = this.explicitLog;
        this.lastClient = this.givenClient;
        this.loaded = false;
        this.closeClient();

        if (this.explicitSource) return playback.setSource(this.explicitSource);
        if (this.explicitLog !== null) return playback.setSource(this.explicitLog);
        if (this.givenClient || server) {
            const client = this.givenClient ?? (this.ownClient = new TranscriptClient(server!));
            if (session) return playback.setSource(client.open(session));
            // The newest session, once the list arrives (and again if a newer one starts before it is chosen).
            playback.setSource(null);
            let chosen: string | undefined;
            const choose = () => {
                const newest = client.sessions[0]?.id;
                if (!newest || chosen) return;
                chosen = newest;
                playback.setSource(client.open(newest));
            };
            this.clientListener = client.onChange(choose);
            choose();
            return;
        }
        playback.setSource(src ? this.sourceForUrl(src, this.flag('follow')) : null);
    }
    private viewKey: string | undefined;
    private lastExplicit: TranscriptSource | null = null;
    private lastLog: string | null = null;
    private lastClient: TranscriptClient | null = null;

    private closeClient(): void {
        this.clientListener?.();
        this.clientListener = null;
        this.ownClient?.close();
        this.ownClient = null;
    }

    /** The title bar's buttons: restart (with show-restart) and play/pause, as TranscriptPlayer draws them. */
    private updateButtons(): void {
        const { view, playback } = this;
        if (!view || !playback) return;
        const doc = this.ownerDocument;
        const playing = playback.playing;
        const playLabel = this.getAttribute('play-label') ?? 'Play the session';
        const pauseLabel = this.getAttribute('pause-label') ?? 'Pause the session';
        const label = playing ? pauseLabel : playLabel;
        const buttons: HTMLElement[] = [];
        if (this.flag('show-restart')) {
            const restartLabel = this.getAttribute('restart-label') ?? 'Restart the session';
            const restart = h(
                doc,
                'button',
                { type: 'button', class: 'cvj-button', 'aria-label': restartLabel, title: this.getAttribute('restart-label') ?? 'Restart' },
                icon(doc, ICONS.restart),
            );
            restart.addEventListener('click', () => this.restart());
            buttons.push(restart);
        }
        const toggle = h(
            doc,
            'button',
            { type: 'button', class: 'cvj-button', 'aria-label': label, title: label },
            icon(doc, playing ? ICONS.pause : ICONS.play),
        );
        toggle.addEventListener('click', () => this.toggle());
        buttons.push(toggle);
        this.moreButton = null;
        if (this.flag('show-controls')) {
            const controlsLabel = this.getAttribute('controls-label') ?? 'Controls';
            const more = h(
                doc,
                'button',
                {
                    type: 'button',
                    class: 'cvj-button',
                    'aria-label': controlsLabel,
                    title: `${controlsLabel} (Ctrl+F)`,
                    'aria-expanded': this.barOpen ? 'true' : 'false',
                    'aria-controls': this.barOpen ? this.bar?.element.id : undefined,
                    'aria-keyshortcuts': 'Control+F Meta+F',
                },
                icon(doc, ICONS.more),
            ) as HTMLButtonElement;
            more.addEventListener('click', () => {
                if (!this.barOpen) return this.openBar();
                // The buttons are redrawn: the focus moves to the new ⋯.
                this.closeBar();
                this.moreButton?.focus();
            });
            this.moreButton = more;
            buttons.push(more);
        } else {
            this.closeBar();
        }
        view.setActions(buttons);
    }

    /** After a change: the buttons, and the events a media element would fire. */
    private stateChanged(): void {
        const playback = this.playback;
        if (!playback) return;
        const playing = playback.playing;
        if (playing !== this.lastPlaying) {
            this.lastPlaying = playing;
            this.updateButtons();
            this.fire(playing ? 'play' : 'pause');
        }
        const status = playback.status;
        if (!this.loaded && status !== 'idle' && status !== 'loading') {
            this.loaded = true;
            this.fire('loadeddata');
        }
        if (status !== this.lastStatus) {
            if (status === 'ended') this.fire('ended');
            if (status === 'error') this.fire('error');
            this.lastStatus = status;
        }
        const now = Date.now();
        // While playing, a few times a second; otherwise (a seek, a restart) at once.
        if (!playing || now - this.lastTimeUpdate >= TIME_UPDATE_MS) {
            this.lastTimeUpdate = now;
            this.fire('timeupdate');
        }
    }

    private fire(type: string): void {
        this.dispatchEvent(new Event(type));
    }

    private flag(name: (typeof ON_BY_DEFAULT)[number] | (typeof OFF_BY_DEFAULT)[number]): boolean {
        const value = this.getAttribute(name);
        if ((ON_BY_DEFAULT as readonly string[]).includes(name)) return value !== 'false';
        return value !== null && value !== 'false';
    }

    /**
     * A boolean property. Given a string, it's the attribute's text (Vue and Svelte set a defined element's static
     * attributes as properties: `loop=""` arrives as `el.loop = ""`, `autoplay="false"` as `el.autoplay = "false"`).
     */
    private setFlag(name: (typeof ON_BY_DEFAULT)[number] | (typeof OFF_BY_DEFAULT)[number], value: boolean | string | null | undefined): void {
        if (value === null || value === undefined) {
            // Back to the default: React 19 sets a property it no longer passes to undefined.
            this.removeAttribute(name);
            return;
        }
        if (typeof value === 'string') {
            this.setAttribute(name, value);
            return;
        }
        if ((ON_BY_DEFAULT as readonly string[]).includes(name)) {
            if (value) this.removeAttribute(name);
            else this.setAttribute(name, 'false');
        } else if (value) this.setAttribute(name, '');
        else this.removeAttribute(name);
    }

    /**
     * An attribute's property, written back to the attribute. Null or undefined removes it, back to its default: React
     * 19 sets a property it no longer passes to undefined.
     */
    private reflect(name: string, value: string | number | null | undefined): void {
        if (value === null || value === undefined) this.removeAttribute(name);
        else this.setAttribute(name, String(value));
    }

    private number(name: string): number | undefined {
        const value = this.getAttribute(name);
        if (value === null || value.trim() === '') return undefined;
        const n = Number(value);
        return Number.isFinite(n) ? n : undefined;
    }

    private historyMode(): HistoryMode {
        const value = this.getAttribute('history');
        if (value === 'instant') return 'instant';
        const n = Number(value);
        return value !== null && value.trim() !== '' && Number.isFinite(n) ? n : 'animate';
    }
}

/** Registers the element as `name` (default `conversation-player`), unless that name is taken; safe on a server. */
export function defineConversationPlayer(name = 'conversation-player'): void {
    if (typeof customElements === 'undefined' || customElements.get(name)) return;
    customElements.define(name, name === 'conversation-player' ? ConversationPlayerElement : class extends ConversationPlayerElement {});
}

declare global {
    interface HTMLElementTagNameMap {
        'conversation-player': ConversationPlayerElement;
    }
}
