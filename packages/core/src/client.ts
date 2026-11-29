import { parseMessage, PROTOCOL_VERSION, type CatalogEntry, type ClientMessage, type From, type ResumeToken, type ServerMessage } from './protocol';
import type { TranscriptSink, TranscriptSource } from './sources';

/*
  A TranscriptClient: one WebSocket to @conversationjs/server (`<base>/v1/ws`,
  protocol v1) carrying the session list, kept current, and any number of
  sessions, each handed out as a TranscriptSource — what the player and the
  stats already take.

  It reconnects on its own (with backoff), and each session resumes from the
  last lines it received: a sleeping tab or a restarted server costs only
  what was missed. One subscription per session per client: opening a
  session again replaces the earlier one.

  Runs in browsers and in Node ≥ 22 (global WebSocket); elsewhere pass a
  WebSocket implementation.
*/

export type ConnectionState = 'connecting' | 'open' | 'closed';

/** How long to let a lagging connection drain before catching up. */
const LAG_RETRY_MS = 250;

export interface TranscriptClientOptions {
    /** A WebSocket implementation (default: the global one). */
    WebSocket?: typeof WebSocket;
    /** Watch the session list (default true), up to this many sessions (default 100). */
    catalog?: boolean;
    catalogLimit?: number;
    /** Reconnect delays: from `minMs`, doubling, up to `maxMs` (defaults 500 and 10000). */
    reconnect?: { minMs?: number; maxMs?: number };
}

interface Subscription {
    sink: TranscriptSink;
    from: From;
    token?: ResumeToken;
    historyDone: boolean;
    /** The first history-start was passed on (a resume's is about the resume, not the session). */
    told: boolean;
    subagents: boolean;
}

/** A WebSocket URL from a relative path or an http(s) URL (`/x/v1/ws` → `ws://host/x/v1/ws` on a page). */
export const webSocketUrl = (url: string, base: string | undefined = (globalThis as { location?: { href: string } }).location?.href): string => {
    const absolute = base ? new URL(url, base) : new URL(url);
    if (absolute.protocol === 'http:') absolute.protocol = 'ws:';
    else if (absolute.protocol === 'https:') absolute.protocol = 'wss:';
    return absolute.toString();
};

export class TranscriptClient {
    private socket: WebSocket | undefined;
    private readonly sessionsById = new Map<string, CatalogEntry>();
    private sorted: readonly CatalogEntry[] = [];
    private readonly subscriptions = new Map<string, Subscription>();
    private readonly listeners = new Set<() => void>();
    private connection: ConnectionState = 'connecting';
    private closedByUser = false;
    private delay: number;
    private timer: ReturnType<typeof setTimeout> | undefined;
    /** The server said which protocol it speaks (in `hello`). */
    serverProtocol: number | undefined;

    constructor(
        readonly url: string,
        private readonly options: TranscriptClientOptions = {},
    ) {
        this.delay = options.reconnect?.minMs ?? 500;
        this.connect();
    }

    /** The newest sessions first, with what each is doing. */
    get sessions(): readonly CatalogEntry[] {
        return this.sorted;
    }

    get state(): ConnectionState {
        return this.connection;
    }

    /** Told when the session list or the connection's state changes. */
    onChange(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** A session as a source: its history from `from` (default the start), then live. */
    open(session: string, options: { from?: From; subagents?: boolean } = {}): TranscriptSource {
        return {
            live: true,
            label: session,
            start: (sink) => {
                const subscription: Subscription = {
                    sink,
                    from: options.from ?? 'start',
                    subagents: options.subagents === true,
                    historyDone: false,
                    told: false,
                };
                this.subscriptions.set(session, subscription);
                this.send({ type: 'subscribe', session, from: subscription.from, ...(subscription.subagents ? { subagents: true } : {}) });
                return () => {
                    if (this.subscriptions.get(session) !== subscription) return;
                    this.subscriptions.delete(session);
                    this.send({ type: 'unsubscribe', session });
                };
            },
        };
    }

    close(): void {
        this.closedByUser = true;
        if (this.timer) clearTimeout(this.timer);
        this.socket?.close();
        this.setState('closed');
    }

    private notify() {
        for (const listener of this.listeners) listener();
    }

    private setState(state: ConnectionState) {
        if (this.connection === state) return;
        this.connection = state;
        this.notify();
    }

    private send(message: ClientMessage) {
        if (this.socket?.readyState === 1) this.socket.send(JSON.stringify(message));
    }

    private connect() {
        const Implementation = this.options.WebSocket ?? globalThis.WebSocket;
        if (!Implementation) throw new Error('No WebSocket available: pass one in the options');
        this.setState('connecting');
        const socket = new Implementation(webSocketUrl(this.url));
        this.socket = socket;
        socket.onopen = () => {
            this.delay = this.options.reconnect?.minMs ?? 500;
            this.setState('open');
            if (this.options.catalog !== false) this.send({ type: 'watch-catalog', limit: this.options.catalogLimit ?? 100 });
            // Every open session resumes where it stopped (or starts as asked, if it never received anything).
            for (const [session, subscription] of this.subscriptions) {
                this.send({
                    type: 'subscribe',
                    session,
                    from: subscription.token ?? subscription.from,
                    ...(subscription.subagents ? { subagents: true } : {}),
                });
            }
        };
        socket.onmessage = (event) => this.receive(parseMessage<ServerMessage>(event.data));
        socket.onclose = () => {
            if (this.socket !== socket) return;
            this.socket = undefined;
            if (this.closedByUser) return this.setState('closed');
            this.setState('connecting');
            this.timer = setTimeout(() => this.connect(), this.delay);
            this.delay = Math.min(this.delay * 2, this.options.reconnect?.maxMs ?? 10_000);
        };
    }

    private sortSessions() {
        this.sorted = [...this.sessionsById.values()].sort((a, b) => b.mtime - a.mtime);
        this.notify();
    }

    private receive(message: ServerMessage | undefined) {
        if (!message) return;
        switch (message.type) {
            case 'hello':
                this.serverProtocol = message.protocol;
                if (message.protocol !== PROTOCOL_VERSION)
                    console.warn(`@conversationjs: the server speaks protocol ${message.protocol}, this client ${PROTOCOL_VERSION}`);
                return;
            case 'catalog':
                this.sessionsById.clear();
                for (const session of message.sessions) this.sessionsById.set(session.id, session);
                return this.sortSessions();
            case 'session-added':
            case 'session-changed':
                this.sessionsById.set(message.session.id, message.session);
                return this.sortSessions();
            case 'session-removed':
                this.sessionsById.delete(message.id);
                return this.sortSessions();
            case 'history-start': {
                const subscription = this.subscriptions.get(message.session);
                if (!subscription || subscription.told) return;
                subscription.told = true;
                if (message.skipped.bytes > 0) subscription.sink.info?.({ skipped: message.skipped });
                return;
            }
            case 'lines': {
                const subscription = this.subscriptions.get(message.session);
                if (!subscription) return;
                // After the first history, a resume's catch-up is new to this sink: it plays as live.
                // A sub-agent's lines don't move the session's resume token: their offsets are their own file's.
                if (message.agent) {
                    subscription.sink.write(message.text, { history: message.history && !subscription.historyDone, agent: message.agent });
                    return;
                }
                subscription.token = { offset: message.offset, generation: message.generation };
                subscription.sink.write(message.text, { history: message.history && !subscription.historyDone });
                return;
            }
            case 'history-end': {
                const subscription = this.subscriptions.get(message.session);
                if (!subscription) return;
                subscription.token = { offset: message.offset, generation: message.generation };
                if (subscription.historyDone) return;
                subscription.historyDone = true;
                subscription.sink.historyEnd();
                return;
            }
            case 'lagged': {
                // The connection couldn't keep up: the server ended the subscription at this token. Catch up from it
                // a moment later; what was missed comes as history, paced by the server.
                const subscription = this.subscriptions.get(message.session);
                if (!subscription) return;
                subscription.token = { offset: message.offset, generation: message.generation };
                const retry = setTimeout(() => {
                    if (this.subscriptions.get(message.session) === subscription)
                        this.send({ type: 'subscribe', session: message.session, from: subscription.token! });
                }, LAG_RETRY_MS);
                (retry as { unref?: () => void }).unref?.();
                return;
            }
            case 'reset': {
                const subscription = this.subscriptions.get(message.session);
                if (!subscription) return;
                // What this sink holds no longer matches the file; whoever opened it must open it again.
                this.subscriptions.delete(message.session);
                this.send({ type: 'unsubscribe', session: message.session });
                subscription.sink.error(new Error('The log was truncated or replaced; open it again'));
                return;
            }
            case 'error': {
                const subscription = message.session ? this.subscriptions.get(message.session) : undefined;
                if (!subscription || !message.session) return;
                this.subscriptions.delete(message.session);
                subscription.sink.error(new Error(message.message));
            }
        }
    }
}
