import { parseMessage, type ServerMessage, type Skipped } from './protocol';
import type { AgentRef, RawRecord } from './types';

/*
  Sources: where a log comes from. A source pushes text into a sink — any
  chunking, lines may be split — and says when the history (what was there
  when it was opened) is done and whether the log has ended. A source that
  follows a growing log never ends; stopping it is the caller's job.

  Browser sources live here. A local file can be followed in Chromium
  through the File System Access API (`fromFileHandle`); anywhere else, run
  `@conversationjs/server` and use a `TranscriptClient` (client.ts) or
  `fromEventSource`.
*/

export interface TranscriptSink {
    /** Raw JSONL text. `history` marks what was already in the log when it was opened; `agent`, a sub-agent's log. */
    write(chunk: string, options?: { history?: boolean; agent?: AgentRef }): void;
    /** Parsed records (for scripted sessions and APIs that hand over objects). */
    records?(records: readonly RawRecord[], options?: { history?: boolean }): void;
    /** Everything that was in the log at the start has been written. */
    historyEnd(): void;
    /** The log is complete. */
    end(): void;
    error(error: unknown): void;
    /** What the source knows about the stream: e.g. that its history starts after some turns it skipped. */
    info?(info: StreamInfo): void;
}

export interface StreamInfo {
    /** The history doesn't start at the log's beginning: this much came before it. */
    skipped?: Skipped;
}

export interface TranscriptSource {
    /** Start delivering into `sink`; the function returned stops it. */
    start(sink: TranscriptSink): () => void;
    /** Whether it follows a log that is still being written. */
    readonly live: boolean;
    /** For a UI: a file name, a URL. */
    readonly label?: string;
}

const DEFAULT_INTERVAL = 1000;

/** A whole log, as text. */
export const fromText = (text: string, label?: string): TranscriptSource => ({
    live: false,
    label,
    start(sink) {
        sink.write(text, { history: true });
        sink.historyEnd();
        sink.end();
        return () => {};
    },
});

/** Parsed records — a scripted session (`scriptToRecords`), or a log fetched as JSON. */
export const fromRecords = (records: readonly RawRecord[], label?: string): TranscriptSource => ({
    live: false,
    label,
    start(sink) {
        if (sink.records) sink.records(records, { history: true });
        else sink.write(records.map((record) => JSON.stringify(record)).join('\n') + '\n', { history: true });
        sink.historyEnd();
        sink.end();
        return () => {};
    },
});

/** Reads a byte stream into the sink, decoding UTF-8 across chunk boundaries. Resolves to the bytes read. */
const pump = async (
    stream: ReadableStream<Uint8Array>,
    sink: TranscriptSink,
    decoder: TextDecoder,
    history: boolean,
    stopped: () => boolean,
): Promise<number> => {
    const reader = stream.getReader();
    let bytes = 0;
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done || stopped()) break;
            bytes += value.byteLength;
            const text = decoder.decode(value, { stream: true });
            if (text) sink.write(text, { history });
        }
    } finally {
        reader.releaseLock();
    }
    return bytes;
};

/** A local file the user picked or dropped — read once (to follow one as it grows, see `fromFileHandle`). */
export const fromFile = (file: Blob & { name?: string }): TranscriptSource => ({
    live: false,
    label: file.name,
    start(sink) {
        let stopped = false;
        void pump(file.stream(), sink, new TextDecoder(), true, () => stopped)
            .then(() => {
                if (stopped) return;
                sink.historyEnd();
                sink.end();
            })
            .catch((error: unknown) => !stopped && sink.error(error));
        return () => {
            stopped = true;
        };
    },
});

export interface FollowOptions {
    /** How often to look for new lines, in ms. */
    interval?: number;
}

/**
 * **A local file followed as it grows** (Chromium's File System Access API):
 * get a handle from `showOpenFilePicker()` or a drop's
 * `getAsFileSystemHandle()`, and new lines appear as Claude Code writes them.
 */
export const fromFileHandle = (handle: FileSystemFileHandle, options: FollowOptions = {}): TranscriptSource => ({
    live: true,
    label: handle.name,
    start(sink) {
        let stopped = false;
        let offset = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const decoder = new TextDecoder();
        const read = async (history: boolean) => {
            const file = await handle.getFile();
            if (file.size < offset) {
                sink.error(new Error(`${handle.name} got shorter; it was replaced or truncated`));
                stopped = true;
                return;
            }
            if (file.size === offset) return;
            const slice = file.slice(offset);
            offset += await pump(slice.stream(), sink, decoder, history, () => stopped);
        };
        const poll = () => {
            if (stopped) return;
            timer = setTimeout(() => {
                read(false)
                    .then(poll)
                    .catch((error: unknown) => !stopped && sink.error(error));
            }, options.interval ?? DEFAULT_INTERVAL);
        };
        read(true)
            .then(() => {
                if (stopped) return;
                sink.historyEnd();
                poll();
            })
            .catch((error: unknown) => !stopped && sink.error(error));
        return () => {
            stopped = true;
            if (timer) clearTimeout(timer);
        };
    },
});

export interface UrlOptions extends FollowOptions {
    /** Keep polling for new lines with `Range` requests (the server must serve the growing file). */
    follow?: boolean;
    init?: RequestInit;
}

/** A log at a URL — streamed in as it downloads, and optionally followed with `Range` requests. */
export const fromUrl = (url: string, options: UrlOptions = {}): TranscriptSource => ({
    live: options.follow === true,
    label: url,
    start(sink) {
        const controller = new AbortController();
        let stopped = false;
        let offset = 0;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const decoder = new TextDecoder();
        const isStopped = () => stopped;
        const fail = (error: unknown) => {
            if (!stopped && !(error instanceof DOMException && error.name === 'AbortError')) sink.error(error);
        };
        const poll = () => {
            if (stopped) return;
            timer = setTimeout(async () => {
                try {
                    const response = await fetch(url, {
                        ...options.init,
                        signal: controller.signal,
                        headers: { ...options.init?.headers, Range: `bytes=${offset}-` },
                    });
                    if (response.status === 206 && response.body) {
                        offset += await pump(response.body, sink, decoder, false, isStopped);
                    } else if (response.status === 200) {
                        // The server ignored the range: take what is past the offset.
                        const bytes = new Uint8Array(await response.arrayBuffer());
                        if (bytes.byteLength > offset) {
                            const text = decoder.decode(bytes.subarray(offset), { stream: true });
                            offset = bytes.byteLength;
                            if (text) sink.write(text);
                        }
                    } else if (response.status !== 416) {
                        throw new Error(`${url}: ${response.status} ${response.statusText}`);
                    }
                    poll();
                } catch (error) {
                    fail(error);
                }
            }, options.interval ?? DEFAULT_INTERVAL);
        };
        fetch(url, { ...options.init, signal: controller.signal })
            .then(async (response) => {
                if (!response.ok || !response.body) throw new Error(`${url}: ${response.status} ${response.statusText}`);
                offset = await pump(response.body, sink, decoder, true, isStopped);
                if (stopped) return;
                sink.historyEnd();
                if (options.follow) poll();
                else sink.end();
            })
            .catch(fail);
        return () => {
            stopped = true;
            controller.abort();
            if (timer) clearTimeout(timer);
        };
    },
});

/**
 * **One session streamed by `@conversationjs/server`** over Server-Sent
 * Events (`<base>/v1/sessions/<id>/stream`, protocol v1): the history, then
 * live lines. A reconnect resumes from the last lines received (the
 * browser sends their token as Last-Event-ID). For several sessions at
 * once, use a `TranscriptClient` (one WebSocket for all).
 */
export const fromEventSource = (url: string, init?: EventSourceInit): TranscriptSource => ({
    live: true,
    label: url,
    start(sink) {
        const source = new EventSource(url, init);
        let historyDone = false;
        const message = (event: Event) => (event instanceof MessageEvent ? parseMessage<ServerMessage>(event.data) : undefined);
        source.addEventListener('lines', (event) => {
            const lines = message(event);
            if (lines?.type === 'lines') sink.write(lines.text, { history: lines.history && !historyDone, ...(lines.agent ? { agent: lines.agent } : {}) });
        });
        let told = false;
        source.addEventListener('history-start', (event) => {
            const start = message(event);
            if (start?.type !== 'history-start' || told) return;
            told = true;
            if (start.skipped.bytes > 0) sink.info?.({ skipped: start.skipped });
        });
        source.addEventListener('history-end', () => {
            if (historyDone) return;
            historyDone = true;
            sink.historyEnd();
        });
        // Falling behind needs nothing here: the server ends the stream at the last lines sent, and EventSource
        // reconnects by itself with their id (Last-Event-ID), resuming from them.
        source.addEventListener('reset', () => {
            sink.error(new Error('The log was truncated or replaced; open it again'));
            source.close();
        });
        // The protocol's own error messages arrive as MessageEvents named "error"; the connection's are plain Events.
        source.addEventListener('error', (event) => {
            const failure = message(event);
            if (failure?.type === 'error') {
                sink.error(new Error(failure.message));
                source.close();
            } else if (source.readyState === EventSource.CLOSED) sink.error(new Error(`Lost the connection to ${url}`));
        });
        return () => source.close();
    },
});
