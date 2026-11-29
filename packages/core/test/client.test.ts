import { describe, expect, it, vi } from 'vitest';
import { TranscriptClient, webSocketUrl } from '../src/client';
import type { ClientMessage, ServerMessage } from '../src/protocol';
import type { TranscriptSink } from '../src/sources';

/** A WebSocket stand-in: records what the client sends, and lets a test play the server. */
class FakeSocket {
    static last: FakeSocket;
    readyState = 0;
    sent: ClientMessage[] = [];
    onopen?: () => void;
    onmessage?: (event: { data: string }) => void;
    onclose?: () => void;
    constructor(readonly url: string) {
        FakeSocket.last = this;
    }
    send(data: string) {
        this.sent.push(JSON.parse(data) as ClientMessage);
    }
    close() {
        this.readyState = 3;
        this.onclose?.();
    }
    open() {
        this.readyState = 1;
        this.onopen?.();
    }
    receive(message: ServerMessage) {
        this.onmessage?.({ data: JSON.stringify(message) });
    }
}

const sink = (): TranscriptSink & { text: string; ends: number; skipped?: unknown } => {
    const s = {
        text: '',
        ends: 0,
        skipped: undefined as unknown,
        write: (chunk: string) => void (s.text += chunk),
        historyEnd: () => void (s.ends += 1),
        end: () => {},
        error: (e: unknown) => {
            throw e;
        },
        info: (info: { skipped?: unknown }) => void (s.skipped = info.skipped),
    };
    return s;
};

describe('the transcript client', () => {
    it('makes WebSocket URLs from relative and http(s) ones', () => {
        expect(webSocketUrl('/x/v1/ws', 'http://localhost:5180/page')).toBe('ws://localhost:5180/x/v1/ws');
        expect(webSocketUrl('https://host/v1/ws')).toBe('wss://host/v1/ws');
    });

    it('passes on what a history skipped, and catches up from where it stopped after falling behind', () => {
        vi.useFakeTimers();
        const client = new TranscriptClient('ws://localhost/v1/ws', { WebSocket: FakeSocket as unknown as typeof WebSocket, catalog: false });
        const socket = FakeSocket.last;
        socket.open();
        const s = sink();
        client.open('s1', { from: { turns: -1 } }).start(s);
        expect(socket.sent.at(-1)).toEqual({ type: 'subscribe', session: 's1', from: { turns: -1 } });

        socket.receive({ type: 'history-start', session: 's1', offset: 900, generation: 'g', skipped: { bytes: 900, turns: 4 } });
        socket.receive({ type: 'lines', session: 's1', text: 'a\n', offset: 902, generation: 'g', history: true });
        socket.receive({ type: 'history-end', session: 's1', offset: 902, generation: 'g' });
        expect(s).toMatchObject({ text: 'a\n', ends: 1, skipped: { bytes: 900, turns: 4 } });

        socket.receive({ type: 'lagged', session: 's1', offset: 902, generation: 'g' });
        vi.advanceTimersByTime(300);
        expect(socket.sent.at(-1)).toEqual({ type: 'subscribe', session: 's1', from: { offset: 902, generation: 'g' } });
        // The catch-up's history-start is about the resume: the sink was told once.
        socket.receive({ type: 'history-start', session: 's1', offset: 902, generation: 'g', skipped: { bytes: 902 } });
        expect(s.skipped).toEqual({ bytes: 900, turns: 4 });
        client.close();
        vi.useRealTimers();
    });
});
