import type { From, ServerMessage } from '@conversationjs/core';
import type { Catalog } from './catalog';
import { FileTail, type TailChunk } from './tail';
import { TurnIndex } from './turn-index';

/*
  The Hub: subscriptions to session logs. One FileTail per log, shared by
  every subscriber and stopped a little after the last one leaves.

  A subscription first receives the history it asked for (from the start,
  or from a resume token) up to where the shared tail stood when it
  subscribed, then `history-end`, then the tail's live lines. Lines that
  arrive while the history is being read are held and sent after it, so
  nothing is lost or repeated.
*/

/**
 * How a subscriber's connection is doing, so the Hub sends no faster than
 * it is read: `wait()` resolves when the connection can take more (the
 * history waits on it before each chunk); `full()` says live lines are
 * piling up (the subscription then ends with `lagged`, and the client
 * resumes from where it stopped). Without one, sends are never held back.
 */
export interface Flow {
    wait(): Promise<void>;
    full(): boolean;
}

export interface HubOptions {
    /** Keep a tail this long after its last subscriber leaves, in ms (default 5000): a reload re-subscribes cheaply. */
    graceMs?: number;
    /** History is sent in chunks of about this many bytes (default 256 KB). */
    chunkBytes?: number;
    /** Poll interval for tails, in ms (default 1000). */
    pollMs?: number;
}

interface Shared {
    tail: FileTail;
    ready: Promise<void>;
    refs: number;
    stopTimer?: ReturnType<typeof setTimeout>;
    /** Where turns start, built the first time a subscription asks for turns, then kept current. */
    index?: Promise<TurnIndex>;
}

export class Hub {
    private readonly tails = new Map<string, Shared>();

    constructor(
        private readonly catalog: Catalog,
        private readonly options: HubOptions = {},
    ) {}

    /** How many files are being tailed now. */
    get openTails(): number {
        return this.tails.size;
    }

    /**
     * Subscribes `send` to a session's log from `from`. Resolves to the
     * function that ends the subscription.
     */
    async subscribe(session: string, from: From, send: (message: ServerMessage) => void, flow?: Flow): Promise<() => void> {
        const file = await this.catalog.file(session);
        if (!file) {
            send({ type: 'error', code: 'not-found', message: `No session ${session}`, session });
            return () => {};
        }
        const shared = this.acquire(file.path);
        let closed = false;
        let live = false;
        const held: TailChunk[] = [];
        const release = () => {
            if (closed) return;
            closed = true;
            stopChunks();
            stopResets();
            this.release(file.path);
        };
        // Where this subscriber has got to (for `lagged`).
        let sent = 0;
        const forward = (chunk: TailChunk) => {
            if (closed) return;
            if (flow?.full()) {
                // The connection can't keep up: end here, and let the client resume from what it has.
                send({ type: 'lagged', session, offset: sent, generation: chunk.generation });
                release();
                return;
            }
            sent = chunk.offset;
            send({ type: 'lines', session, text: chunk.text, offset: chunk.offset, generation: chunk.generation, history: false });
        };
        const stopChunks = shared.tail.onChunk((chunk) => (live ? forward(chunk) : held.push(chunk)));
        const stopResets = shared.tail.onReset((generation) => {
            held.length = 0;
            send({ type: 'reset', session, generation });
        });

        try {
            await shared.ready;
            // The history is what is in the file now: let the shared tail catch up before taking where it stands.
            await shared.tail.read();
        } catch {
            release();
            send({ type: 'error', code: 'gone', message: `The log of ${session} can't be read`, session });
            return () => {};
        }
        const tail = shared.tail;
        const historyEnd = tail.offset;
        let start = 0;
        let index: TurnIndex | undefined;
        if (from === 'end') start = historyEnd;
        else if (typeof from === 'object' && 'turns' in from) {
            index = await this.indexOf(shared);
            if (closed) return release;
            start = Math.min(index.startOf(from.turns, historyEnd), historyEnd);
        } else if (typeof from === 'object') {
            if (from.generation === tail.generation && from.offset >= 0 && from.offset <= historyEnd) start = from.offset;
            else send({ type: 'reset', session, generation: tail.generation });
        }
        send({
            type: 'history-start',
            session,
            offset: start,
            generation: tail.generation,
            skipped: { bytes: start, ...(index ? { turns: index.before(start) } : start === 0 ? { turns: 0 } : {}) },
        });
        try {
            sent = start;
            for await (const chunk of tail.readRange(start, historyEnd, this.options.chunkBytes)) {
                // No faster than the connection takes it: a 15 MB history doesn't pile up in memory.
                if (flow) await flow.wait();
                if (closed) return release;
                sent = chunk.offset;
                send({ type: 'lines', session, text: chunk.text, offset: chunk.offset, generation: chunk.generation, history: true });
            }
        } catch {
            release();
            send({ type: 'error', code: 'gone', message: `The log of ${session} can't be read`, session });
            return () => {};
        }
        if (closed) return release;
        sent = historyEnd;
        send({ type: 'history-end', session, offset: historyEnd, generation: tail.generation });
        for (const chunk of held.splice(0)) if (chunk.offset > historyEnd) forward(chunk);
        live = true;
        return release;
    }

    /** The log's turn index: built once from what is there, then fed by the tail as it grows. */
    private indexOf(shared: Shared): Promise<TurnIndex> {
        shared.index ??= (async () => {
            const index = new TurnIndex();
            // Lines arriving while the history is scanned are indexed as they come (the index keeps itself sorted).
            shared.tail.onChunk((chunk) => index.add(chunk.text, chunk.offset - Buffer.byteLength(chunk.text)));
            const end = shared.tail.offset;
            for await (const chunk of shared.tail.readRange(0, end)) index.add(chunk.text, chunk.offset - Buffer.byteLength(chunk.text));
            return index;
        })();
        return shared.index;
    }

    private acquire(path: string): Shared {
        let shared = this.tails.get(path);
        if (shared) {
            shared.refs += 1;
            if (shared.stopTimer) clearTimeout(shared.stopTimer);
            shared.stopTimer = undefined;
            return shared;
        }
        const tail = new FileTail(path, { interval: this.options.pollMs });
        shared = { tail, ready: tail.start(), refs: 1 };
        shared.ready.catch(() => {});
        this.tails.set(path, shared);
        return shared;
    }

    private release(path: string) {
        const shared = this.tails.get(path);
        if (!shared) return;
        shared.refs -= 1;
        if (shared.refs > 0) return;
        shared.stopTimer = setTimeout(() => {
            if (shared.refs > 0) return;
            shared.tail.stop();
            this.tails.delete(path);
        }, this.options.graceMs ?? 5000);
        shared.stopTimer.unref?.();
    }

    /** Stops every tail now. */
    close(): void {
        for (const shared of this.tails.values()) {
            if (shared.stopTimer) clearTimeout(shared.stopTimer);
            shared.tail.stop();
        }
        this.tails.clear();
    }
}
