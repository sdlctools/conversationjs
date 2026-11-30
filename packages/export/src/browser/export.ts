import { THEMES } from '@conversationjs/core';
import { BUNDLED_FONTS, FALLBACK_FONTS, cellWidthOf, type BundledFontName, type FontBytes, type FontSet } from '../fonts';
import { createLayout, type LayoutOptions } from '../layout';
import { buildPalette, type Rgb } from '../render/palette';
import { assembleGif, frameKeys, openPlayback, planSegments, samplePalette, type PlaybackOptions } from '../frames';
import { FAMILY, prepareJob, type WorkerJob, type WorkerReply, type WorkerRequest } from './handler';

/*
  exportGif(): the browser version. Plans the segments on the page, encodes them in a pool of Web Workers (the page
  stays responsive), joins the GIF. Everything stays in the browser: the log is never uploaded.
*/

export interface ExportProgress {
    phase: 'loading' | 'planning' | 'encoding' | 'done';
    /** Segments encoded, of `total`. */
    done: number;
    total: number;
    /** Bytes of GIF so far. */
    bytes: number;
}

export interface ExportOptions extends PlaybackOptions, Omit<LayoutOptions, 'cellWidth'> {
    theme?: 'dark' | 'light';
    renderer?: 'atlas' | 'canvas';
    /** A bundled font (default 'dejavu-sans-mono') or your own font files. */
    font?: BundledFontName | FontSet;
    /** Web Workers (default: the processor count, at most 8). */
    workers?: number;
    /** Stop when the GIF grows past this many bytes (rejects with an error saying what would help). */
    maxBytes?: number;
    onProgress?: (p: ExportProgress) => void;
    signal?: AbortSignal;
    /** How a worker is made (default: this package's module worker). Tests pass an in-process one. */
    createWorker?: () => WorkerLike;
    /** How a URL is read (default: fetch). */
    read?: (url: URL) => Promise<FontBytes>;
}

export interface GifExport {
    blob: Blob;
    bytes: number;
    frames: number;
    width: number;
    height: number;
    /** Turns in the log, and how many are animated. */
    turns: number;
    animated: number;
    durationMs: number;
    /** Clusters no font or the platform could draw (drawn as a box). */
    missing: string[];
}

/** What exportGif needs of a worker (a Web Worker fits). */
export interface WorkerLike {
    postMessage(msg: WorkerRequest, transfer?: Transferable[]): void;
    addEventListener(type: 'message', fn: (e: { data: WorkerReply }) => void): void;
    removeEventListener(type: 'message', fn: (e: { data: WorkerReply }) => void): void;
    terminate(): void;
}

const defaultWorker = (): WorkerLike => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
const fetchBytes = async (url: URL) => new Uint8Array(await (await fetch(url)).arrayBuffer());
const abortError = () => Object.assign(new Error('The export was cancelled'), { name: 'AbortError' });

export const exportGif = async (log: string, options: ExportOptions = {}): Promise<GifExport> => {
    const { signal, onProgress } = options;
    const progress = (p: ExportProgress) => onProgress?.(p);
    const check = () => {
        if (signal?.aborted) throw abortError();
    };
    const read = options.read ?? fetchBytes;
    progress({ phase: 'loading', done: 0, total: 0, bytes: 0 });
    let fonts: FontSet;
    if (typeof options.font === 'object') fonts = options.font;
    else {
        const f = BUNDLED_FONTS[options.font ?? 'dejavu-sans-mono'];
        const [regular, bold, italic] = await Promise.all([f.regular, f.bold, f.italic].map(read));
        fonts = { regular: regular!, bold: bold!, italic: italic! };
    }
    const [symbols, hebrew, arabic] = await Promise.all([FALLBACK_FONTS.symbols, FALLBACK_FONTS.hebrew, FALLBACK_FONTS.arabic].map(read));
    check();
    const fontSize = options.fontSize ?? 14;
    const layoutOptions: LayoutOptions = {
        cellWidth: cellWidthOf(fonts.regular, fontSize),
        fontSize,
        ...(options.cols !== undefined ? { cols: options.cols } : {}),
        ...(options.rows !== undefined ? { rows: options.rows } : {}),
        ...(options.lineHeight !== undefined ? { lineHeight: options.lineHeight } : {}),
        ...(options.chrome !== undefined ? { chrome: options.chrome } : {}),
        ...(options.title !== undefined ? { title: options.title } : {}),
        ...(options.dir !== undefined ? { dir: options.dir } : {}),
        ...(options.arabic !== undefined ? { arabic: options.arabic } : {}),
    };
    const layout = createLayout(layoutOptions);
    const playbackOptions: PlaybackOptions = {
        ...(options.turns !== undefined ? { turns: options.turns } : {}),
        ...(options.fps !== undefined ? { fps: options.fps } : {}),
        ...(options.player ? { player: options.player } : {}),
    };
    const job: WorkerJob = {
        log,
        playback: playbackOptions,
        layout: layoutOptions,
        theme: options.theme ?? 'dark',
        renderer: options.renderer ?? 'atlas',
        fonts,
        fallbacks: [symbols!, hebrew!, arabic!],
        arabic: arabic!,
    };

    progress({ phase: 'planning', done: 0, total: 0, bytes: 0 });
    const playback = openPlayback(log, playbackOptions);
    const segs = planSegments(frameKeys(playback), 600);
    let palette: Rgb[];
    if (job.renderer === 'atlas') palette = buildPalette(THEMES[job.theme]).colors;
    else {
        // The canvas renderer's palette is sampled on the page, with the same fonts and canvas as the workers.
        const p = await prepareJob(job);
        palette = samplePalette(log, playbackOptions, p.layout, p.renderer);
    }
    check();

    const count = Math.max(1, Math.min(options.workers ?? Math.min(8, globalThis.navigator?.hardwareConcurrency ?? 4), segs.length));
    const pool = Array.from({ length: count }, options.createWorker ?? defaultWorker);
    const parts: Uint8Array[] = new Array(segs.length);
    const missing = new Set<string>();
    let next = 0;
    let done = 0;
    let bytes = 0;
    let frames = 0;
    const onAbort = () => pool.forEach((w) => w.terminate());
    signal?.addEventListener('abort', onAbort);
    try {
        for (const w of pool) w.postMessage({ type: 'job', job });
        progress({ phase: 'encoding', done, total: segs.length, bytes });
        await Promise.all(
            pool.map(async (w) => {
                while (next < segs.length) {
                    check();
                    const i = next++;
                    const reply = await new Promise<WorkerReply>((resolve, reject) => {
                        const fn = (e: { data: WorkerReply }) => {
                            w.removeEventListener('message', fn);
                            resolve(e.data);
                        };
                        w.addEventListener('message', fn);
                        signal?.addEventListener('abort', () => reject(abortError()), { once: true });
                        w.postMessage({ type: 'segment', seg: segs[i]!, palette });
                    });
                    if (reply.type === 'error') throw new Error(reply.message);
                    parts[i] = reply.bytes;
                    for (const m of reply.missing) missing.add(m);
                    bytes += reply.bytes.length;
                    frames += reply.frames;
                    done += 1;
                    progress({ phase: 'encoding', done, total: segs.length, bytes });
                    if (options.maxBytes !== undefined && bytes > options.maxBytes)
                        throw new Error(
                            `The GIF passed ${(options.maxBytes / 1048576).toFixed(1)} MB: try fewer turns, fewer rows or columns, a smaller font, or a higher speed`,
                        );
                }
            }),
        );
    } finally {
        signal?.removeEventListener('abort', onAbort);
        pool.forEach((w) => w.terminate());
    }
    const gif = assembleGif(layout.width, layout.height, palette, parts);
    progress({ phase: 'done', done, total: segs.length, bytes: gif.length });
    return {
        blob: new Blob([gif as Uint8Array<ArrayBuffer>], { type: 'image/gif' }),
        bytes: gif.length,
        frames,
        width: layout.width,
        height: layout.height,
        turns: playback.turns,
        animated: playback.animated,
        durationMs: playback.player.duration,
        missing: [...missing],
    };
};

export { FAMILY as EXPORT_FONT_FAMILY };
