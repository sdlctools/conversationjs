import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { THEMES } from '@conversationjs/core';
import { exportGif, type ExportProgress, type WorkerLike } from '../src/browser/export';
import { createHandler, type WorkerReply } from '../src/browser/handler';
import { createLayout } from '../src/layout';
import { cellWidthOf } from '../src/fonts';
import { createAtlasRenderer } from '../src/render/atlas';
import { encodeGif } from '../src/frames';
import { DEJAVU, NOTO_ARABIC, NOTO_HEBREW, SAMPLE } from './helpers';
import { decodeGif } from './gif-decode';

// The worker's own handler, run in-process (the real Worker only wraps it).
const inProcess = (): WorkerLike => {
    const listeners = new Set<(e: { data: WorkerReply }) => void>();
    const handle = createHandler((reply) => queueMicrotask(() => listeners.forEach((fn) => fn({ data: reply }))));
    return {
        postMessage: (m) => void handle(m),
        addEventListener: (_t, fn) => listeners.add(fn),
        removeEventListener: (_t, fn) => listeners.delete(fn),
        terminate: () => listeners.clear(),
    };
};
const read = async (url: URL) => readFileSync(url);
const long = SAMPLE + SAMPLE.replaceAll('"uuid":"', '"uuid":"x').replaceAll('"parentUuid":"', '"parentUuid":"x');

describe('exportGif (the browser version)', () => {
    it('gives the same bytes as one pass, from several workers', async () => {
        const result = await exportGif(SAMPLE, { workers: 3, createWorker: inProcess, read });
        const layout = createLayout({ cellWidth: cellWidthOf(DEJAVU.regular, 14) });
        const r = createAtlasRenderer(layout, { theme: THEMES.dark, fonts: DEJAVU, fallbacks: [DEJAVU.regular, NOTO_HEBREW, NOTO_ARABIC] });
        const one = encodeGif(SAMPLE, {}, layout, r, r.palette.colors);
        expect(new Uint8Array(await result.blob.arrayBuffer())).toEqual(one);
        expect(result).toMatchObject({ width: layout.width, height: layout.height, turns: 2, animated: 2, missing: [] });
        expect(result.frames).toBe(decodeGif(one).frames.length);
        expect(result.blob.type).toBe('image/gif');
    });

    it('reports progress, in order, to done', async () => {
        const seen: ExportProgress[] = [];
        await exportGif(long, { workers: 2, createWorker: inProcess, read, onProgress: (p) => seen.push(p) });
        expect(seen.map((p) => p.phase)).toEqual(expect.arrayContaining(['loading', 'planning', 'encoding', 'done']));
        const encoding = seen.filter((p) => p.phase === 'encoding');
        expect(encoding.map((p) => p.done)).toEqual([...encoding.map((p) => p.done)].sort((a, b) => a - b));
        expect(seen.at(-1)!.phase).toBe('done');
    });

    it('stops when cancelled', async () => {
        const ac = new AbortController();
        const run = exportGif(long, { createWorker: inProcess, read, signal: ac.signal, onProgress: (p) => p.phase === 'encoding' && ac.abort() });
        await expect(run).rejects.toMatchObject({ name: 'AbortError' });
    });

    it('stops at maxBytes, saying what would help', async () => {
        await expect(exportGif(SAMPLE, { createWorker: inProcess, read, maxBytes: 100_000 })).rejects.toThrow(/try fewer turns/);
    });

    it('takes the options to the workers: theme, size, direction', async () => {
        const result = await exportGif(SAMPLE, { createWorker: inProcess, read, theme: 'light', cols: 60, rows: 10, dir: 'rtl', chrome: false });
        const gif = decodeGif(new Uint8Array(await result.blob.arrayBuffer()));
        expect(gif.width).toBe(28 + 60 * 9);
        expect(gif.palette[gif.frames[0]!.composite[0]!]).toEqual([255, 255, 255]);
    });
});
