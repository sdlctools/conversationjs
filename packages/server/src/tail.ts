import { createReadStream, watch, type FSWatcher } from 'node:fs';
import { stat } from 'node:fs/promises';
import { generationOf, readSlice } from './claude-home';

/*
  One file, followed as it grows, for any number of readers: the Hub keeps
  one FileTail per log however many clients watch it.

  It delivers whole lines only, so offsets are always at line boundaries
  and UTF-8 is never split. `fs.watch` triggers a read; `stat` is the truth;
  a poll catches what the watcher misses. A file truncated or replaced (a
  new inode, or shorter than what was read) gets a new generation, and
  readers are told to start over.
*/

export interface TailChunk {
    /** Whole lines. */
    text: string;
    /** The byte offset after them. */
    offset: number;
    generation: string;
}

const NEWLINE = 0x0a;
const SEEK_BLOCK = 64 * 1024;

/** The offset just after the last newline at or before `size`: where whole lines end. */
export const lineAlignedEnd = async (path: string, size: number): Promise<number> => {
    let end = size;
    while (end > 0) {
        const start = Math.max(0, end - SEEK_BLOCK);
        const block = await readSlice(path, start, end - start);
        const index = block.lastIndexOf(NEWLINE);
        if (index !== -1) return start + index + 1;
        end = start;
    }
    return 0;
};

export class FileTail {
    generation = '';
    /** Bytes delivered so far: always at a line boundary. */
    offset = 0;
    private pending: Buffer = Buffer.alloc(0);
    private readonly listeners = new Set<(chunk: TailChunk) => void>();
    private readonly resetListeners = new Set<(generation: string) => void>();
    private watcher: FSWatcher | undefined;
    private timer: ReturnType<typeof setInterval> | undefined;
    private loop: Promise<void> | undefined;
    private again = false;
    private stopped = false;

    constructor(
        readonly path: string,
        private readonly options: { interval?: number } = {},
    ) {}

    /** Starts at the file's current end (whole lines); what is already there is read with `readRange`. */
    async start(): Promise<void> {
        const info = await stat(this.path);
        this.generation = generationOf(info);
        this.offset = await lineAlignedEnd(this.path, info.size);
        this.pending = info.size > this.offset ? await readSlice(this.path, this.offset, info.size - this.offset) : Buffer.alloc(0);
        try {
            this.watcher = watch(this.path, () => void this.read());
            this.watcher.on('error', () => this.watcher?.close());
        } catch {
            // polling alone will do
        }
        this.timer = setInterval(() => void this.read(), this.options.interval ?? 1000);
        this.timer.unref?.();
    }

    stop(): void {
        this.stopped = true;
        this.watcher?.close();
        if (this.timer) clearInterval(this.timer);
    }

    onChunk(listener: (chunk: TailChunk) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    onReset(listener: (generation: string) => void): () => void {
        this.resetListeners.add(listener);
        return () => this.resetListeners.delete(listener);
    }

    /** Whole lines between two line-aligned offsets, in chunks of about `chunkBytes`. */
    async *readRange(from: number, to: number, chunkBytes = 256 * 1024): AsyncGenerator<TailChunk> {
        let position = from;
        let carry: Buffer = Buffer.alloc(0);
        while (position < to) {
            const block = await readSlice(this.path, position, Math.min(chunkBytes, to - position));
            if (block.length === 0) break;
            position += block.length;
            const data = carry.length ? Buffer.concat([carry, block]) : block;
            const cut = position >= to ? data.length : data.lastIndexOf(NEWLINE) + 1;
            if (cut <= 0) {
                carry = data;
                continue;
            }
            carry = Buffer.from(data.subarray(cut));
            yield { text: data.subarray(0, cut).toString('utf8'), offset: position - carry.length, generation: this.generation };
        }
    }

    /**
     * Reads what was appended since the last read and tells listeners about
     * whole lines, or a reset. Resolves once the file has been read up to its
     * size at the time of the call: a call during a read waits for that read
     * and the re-read it queues.
     */
    read(): Promise<void> {
        if (this.stopped) return Promise.resolve();
        if (this.loop) {
            this.again = true;
            return this.loop;
        }
        this.loop = (async () => {
            do {
                this.again = false;
                await this.readOnce();
            } while (this.again && !this.stopped);
        })().finally(() => {
            this.loop = undefined;
        });
        return this.loop;
    }

    private async readOnce(): Promise<void> {
        try {
            const info = await stat(this.path);
            const generation = generationOf(info);
            const known = this.offset + this.pending.length;
            if (generation !== this.generation || info.size < known) {
                // Replaced or truncated: what readers have no longer applies.
                this.generation = generation;
                this.offset = await lineAlignedEnd(this.path, info.size);
                this.pending = info.size > this.offset ? await readSlice(this.path, this.offset, info.size - this.offset) : Buffer.alloc(0);
                for (const listener of this.resetListeners) listener(generation);
            } else if (info.size > known) {
                await new Promise<void>((done, fail) => {
                    const stream = createReadStream(this.path, { start: known, end: info.size - 1 });
                    stream.on('data', (chunk) => this.deliver(chunk as Buffer));
                    stream.on('end', done);
                    stream.on('error', fail);
                });
            }
        } catch {
            // Gone for now: the Catalog reports a removal; a later read may find it again.
        }
    }

    private deliver(bytes: Buffer) {
        if (this.stopped) return;
        const data = this.pending.length ? Buffer.concat([this.pending, bytes]) : bytes;
        const cut = data.lastIndexOf(NEWLINE) + 1;
        if (cut === 0) {
            this.pending = Buffer.from(data);
            return;
        }
        this.pending = Buffer.from(data.subarray(cut));
        this.offset += cut;
        const chunk: TailChunk = { text: data.subarray(0, cut).toString('utf8'), offset: this.offset, generation: this.generation };
        for (const listener of this.listeners) listener(chunk);
    }
}
