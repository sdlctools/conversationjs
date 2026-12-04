import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CatalogEntry, TranscriptClient, TranscriptSource } from '@conversationjs/core';
import { ConversationPlayerElement, defineConversationPlayer } from '../src/index';

const SAMPLE = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');

/** Lets queued microtasks (attribute batches, removals) run. */
const settle = () => new Promise<void>((done) => setTimeout(done, 0));

const make = async (attributes: Record<string, string> = {}, setUp?: (element: ConversationPlayerElement) => void) => {
    const element = document.createElement('conversation-player');
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    setUp?.(element);
    document.body.appendChild(element);
    await settle();
    const root = element.shadowRoot!;
    return { element, root, terminal: () => root.querySelector<HTMLElement>('.cvj-terminal')! };
};

afterEach(() => {
    document.body.replaceChildren();
    vi.unstubAllGlobals();
});

describe('<conversation-player>', () => {
    it('is defined once, as conversation-player, and under another name when asked', () => {
        expect(customElements.get('conversation-player')).toBe(ConversationPlayerElement);
        defineConversationPlayer();
        expect(customElements.get('conversation-player')).toBe(ConversationPlayerElement);
        defineConversationPlayer('my-session-player');
        expect(customElements.get('my-session-player')!.prototype).toBeInstanceOf(ConversationPlayerElement);
    });

    it('draws the terminal in its shadow root, with the shared stylesheet, as its attributes say', async () => {
        const { element, root, terminal } = await make(
            { 'window-title': '~/app — claude', theme: 'light', rows: '10', dir: 'rtl', autoplay: 'false' },
            (el) => {
                el.log = SAMPLE;
            },
        );
        expect(root.adoptedStyleSheets.length + root.querySelectorAll('style').length).toBeGreaterThan(0);
        expect(terminal()).toHaveClass('cvj-terminal', 'cvj-theme-light');
        expect(terminal().getAttribute('part')).toBe('terminal');
        expect(terminal().style.getPropertyValue('--cvj-rows')).toBe('10');
        expect(root.querySelector('.cvj-title')).toHaveTextContent('~/app — claude');
        expect(root.querySelector('.cvj-screen')).toHaveAttribute('dir', 'rtl');
        // The host's own title stays free: no tooltip over the whole player.
        expect(element.hasAttribute('title')).toBe(false);

        element.setAttribute('chrome', 'false');
        await settle();
        expect(root.querySelector('.cvj-titlebar')).toBeNull();
    });

    it('is controlled as a media element: methods, properties, events', async () => {
        const events: string[] = [];
        const { element, root } = await make({ autoplay: 'false' }, (el) => {
            for (const type of ['play', 'pause', 'timeupdate', 'loadeddata', 'ended']) el.addEventListener(type, () => events.push(type));
            el.log = SAMPLE;
        });
        expect(element.status).toBe('paused');
        expect(element.paused).toBe(true);
        expect(element.duration).toBeGreaterThan(30_000);
        expect(element.meta.title).toBe('Retries for the image import job');
        expect(events).toContain('loadeddata');

        element.seek(20_000);
        expect(element.position).toBe(20_000);
        expect(element.playing).toBe(false);
        expect(events.at(-1)).toBe('timeupdate');
        expect(root.querySelector('.cvj-lines')!.children.length).toBeGreaterThan(5);

        element.play();
        expect(element.playing).toBe(true);
        expect(events).toContain('play');
        expect(root.querySelector('.cvj-actions button')).toHaveAttribute('aria-label', 'Pause the session');
        element.position = 5_000;
        expect(element.playing).toBe(true);
        element.pause();
        expect(events.filter((e) => e === 'pause')).toHaveLength(1);

        element.skipToEnd();
        element.seek(element.duration + 10);
        expect(element.status).toBe('ended');
        expect(events).toContain('ended');
    });

    it('starts at start-at, and its play button plays and pauses', async () => {
        const { element, root } = await make({ autoplay: 'false', 'start-at': '28000', 'show-restart': '', 'play-label': 'Lecture' }, (el) => {
            el.log = SAMPLE;
        });
        expect(element.position).toBe(28_000);
        const buttons = root.querySelectorAll<HTMLButtonElement>('.cvj-actions button');
        expect([...buttons].map((b) => b.getAttribute('aria-label'))).toEqual(['Restart the session', 'Lecture']);
        buttons[1]!.click();
        expect(element.playing).toBe(true);
        root.querySelector<HTMLButtonElement>('.cvj-actions button[aria-label="Pause the session"]')!.click();
        expect(element.playing).toBe(false);
        root.querySelector<HTMLButtonElement>('.cvj-actions button[aria-label="Restart the session"]')!.click();
        expect(element.position).toBe(0);
    });

    it('fetches src', async () => {
        const fetch = vi.fn(async (_url: string) => new Response(SAMPLE));
        vi.stubGlobal('fetch', fetch);
        const { element } = await make({ src: '/conversations/a.jsonl', autoplay: 'false' });
        await vi.waitFor(() => expect(element.duration).toBeGreaterThan(30_000));
        expect(fetch.mock.calls[0]![0]).toBe('/conversations/a.jsonl');
    });

    it('follows a live session: the newest, or the one named', async () => {
        const listeners = new Set<() => void>();
        const opened: string[] = [];
        const client = {
            sessions: [] as CatalogEntry[],
            onChange: (listener: () => void) => (listeners.add(listener), () => listeners.delete(listener)),
            open: (id: string): TranscriptSource => (opened.push(id), { live: true, label: id, start: () => () => {} }),
            close: () => {},
        };
        const { element } = await make({ server: '/__conversationjs/v1/ws' }, (el) => {
            el.client = client as unknown as TranscriptClient;
        });
        expect(opened).toEqual([]);
        client.sessions = [{ id: 'newest', project: '-w', size: 1, mtime: 2, state: 'working' }];
        listeners.forEach((listener) => listener());
        expect(opened).toEqual(['newest']);
        expect(element.live).toBe(true);
        element.setAttribute('session', 'chosen');
        await settle();
        expect(opened).toEqual(['newest', 'chosen']);
    });

    it('reads a string given to a boolean property as the attribute would be read (as Vue and Svelte set them)', async () => {
        const { element } = await make({}, (el) => {
            el.log = SAMPLE;
        });
        (element as unknown as { loop: string }).loop = '';
        (element as unknown as { autoplay: string }).autoplay = 'false';
        expect(element.loop).toBe(true);
        expect(element.autoplay).toBe(false);
        element.loop = false;
        expect(element.hasAttribute('loop')).toBe(false);
    });

    it('goes back to a default when a property is set to undefined or null (as React 19 does with a prop it drops)', async () => {
        const { element } = await make({}, (el) => {
            el.log = SAMPLE;
        });
        element.rows = 12;
        element.windowTitle = 'T';
        element.autoplay = false;
        element.loop = true;
        expect([element.getAttribute('rows'), element.getAttribute('window-title'), element.autoplay, element.loop]).toEqual(['12', 'T', false, true]);
        element.rows = undefined;
        element.windowTitle = null;
        element.autoplay = undefined;
        element.loop = undefined;
        element.src = undefined;
        for (const name of ['rows', 'window-title', 'autoplay', 'loop', 'src']) expect(element.hasAttribute(name), name).toBe(false);
        expect([element.rows, element.autoplay, element.loop]).toEqual([18, true, false]);
    });

    it('reads src through sourceForUrl, which a subclass can override', async () => {
        const asked: string[] = [];
        customElements.define(
            'page-session-player',
            class extends ConversationPlayerElement {
                protected override sourceForUrl(url: string): TranscriptSource {
                    asked.push(url);
                    return { live: false, label: url, start: (sink) => (sink.write(SAMPLE, { history: true }), sink.historyEnd(), sink.end(), () => {}) };
                }
            },
        );
        const element = document.createElement('page-session-player') as ConversationPlayerElement;
        element.setAttribute('src', '/conversations/a.jsonl');
        element.setAttribute('autoplay', 'false');
        document.body.appendChild(element);
        await settle();
        expect(asked).toEqual(['/conversations/a.jsonl']);
        expect(element.duration).toBeGreaterThan(30_000);
        expect(element.player?.isEnded).toBe(true);
    });

    it('takes a property set before it was defined', async () => {
        const early = document.createElement('late-session-player') as ConversationPlayerElement;
        early.log = SAMPLE;
        early.setAttribute('autoplay', 'false');
        document.body.appendChild(early);
        defineConversationPlayer('late-session-player');
        await settle();
        expect(early.duration).toBeGreaterThan(30_000);
    });

    it('lets everything go when removed, and keeps it when only moved', async () => {
        const { element } = await make({ autoplay: 'false' }, (el) => {
            el.log = SAMPLE;
        });
        element.seek(10_000);
        const other = document.createElement('div');
        document.body.appendChild(other);
        other.appendChild(element);
        await settle();
        expect(element.position).toBe(10_000);
        element.remove();
        await settle();
        expect(element.status).toBe('idle');
        expect(element.shadowRoot!.querySelector('.cvj-terminal')).toBeNull();
    });
});
