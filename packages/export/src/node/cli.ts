import { readFile, writeFile } from 'node:fs/promises';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { Worker, type MessagePort } from 'node:worker_threads';
import { THEMES, type Theme } from '@conversationjs/core';
import { BUNDLED_FONTS, FALLBACK_FONTS, cellWidthOf, type BundledFontName, type FontBytes, type FontSet } from '../fonts';
import { createLayout, type Layout, type LayoutOptions } from '../layout';
import { createAtlasRenderer, type AtlasRenderer } from '../render/atlas';
import { createCanvasRenderer, createPlatformGlyph, type CreateCanvas } from '../render/canvas';
import { createArabicShaper } from '../render/shaper';
import { hasArabic } from '../text/arabic';
import {
    assembleGif,
    encodeSegment,
    frameKeys,
    openPlayback,
    planSegments,
    samplePalette,
    type FrameRenderer,
    type PlaybackOptions,
    type SegmentResult,
} from '../frames';
import type { Rgb } from '../render/palette';

/*
  conversationjs-export: a session log → an animated GIF, on one's own machine. Segments are encoded in worker
  threads; the canvas renderer, and the atlas's colour emoji and CJK, use skia-canvas when it is installed.
*/

export const USAGE = `Usage: conversationjs-export <log.jsonl | -> -o <out.gif> [options]

  Writes an animated GIF of a Claude Code session playing, as the conversationjs Terminal shows it.

  -o, --out <file>        the GIF to write (required)
  --turns <n|all>         the last n turns animated, the ones before already printed (default 30)
  --renderer <name>       atlas (default: the same bytes on every machine) or canvas (needs skia-canvas)
  --dir <ltr|rtl|auto>    the terminal's direction (default ltr; auto: line by line)
  --theme <dark|light>    (default dark)
  --font <name>           dejavu-sans-mono (default) or jetbrains-mono
  --font-file <file>      your own monospace font (TTF or OTF), instead of --font
  --font-file-bold <file>, --font-file-italic <file>
                          its bold and italic files (else bold and italic are drawn regular)
  --cols <n>, --rows <n>  the terminal's size in cells (default 100 × 22)
  --font-size <px>        (default 14)
  --fps <n>               samples per second of playback (default 10)
  --speed <x>             playback speed (default 1)
  --title <text>          the window's title (default "claude")
  --no-title-bar          no window title bar
  --max-mb <n>            stop if the GIF grows past n MB
  --jobs <n>              worker threads (default: the processor count, at most 8)
  -q, --quiet             no progress or summary
  -h, --help

  Mask secrets first with conversationjs-redact if the GIF is to be shared.
`;

/** Everything a worker needs to draw and encode, in a form that crosses threads. */
export interface Job {
    log: string;
    playback: PlaybackOptions;
    layout: Omit<LayoutOptions, 'cellWidth'>;
    theme: 'dark' | 'light';
    renderer: 'atlas' | 'canvas';
    font: { bundled: BundledFontName } | { files: { regular: string; bold?: string; italic?: string } };
}

const SKIA_FAMILY = 'conversationjs-export';
let skiaP: Promise<CreateCanvas | undefined> | undefined;
/** skia-canvas, if installed, with the job's fonts registered. */
const loadSkia = (files: string[]): Promise<CreateCanvas | undefined> =>
    (skiaP ??= import('skia-canvas' as string)
        .then((m: { Canvas: new (w: number, h: number) => unknown; FontLibrary: { use(family: string, files: string[]): void } }) => {
            m.FontLibrary.use(SKIA_FAMILY, files);
            return ((w: number, h: number) => new m.Canvas(w, h)) as CreateCanvas;
        })
        .catch(() => undefined));

const fontFiles = (job: Job): { regular: string; bold?: string; italic?: string } => {
    if ('files' in job.font) return job.font.files;
    const f = BUNDLED_FONTS[job.font.bundled];
    return { regular: f.regular.pathname, bold: f.bold.pathname, italic: f.italic.pathname };
};

export interface Prepared {
    layout: Layout;
    renderer: FrameRenderer;
    atlas?: AtlasRenderer;
    /** skia-canvas was found. */
    platform: boolean;
}

/** The layout and renderer for a job (each worker prepares its own; the atlas makes the same palette everywhere). */
export const prepare = async (job: Job): Promise<Prepared> => {
    const files = fontFiles(job);
    const read = (p: string) => readFile(p);
    const fonts: FontSet = {
        regular: await read(files.regular),
        ...(files.bold ? { bold: await read(files.bold) } : {}),
        ...(files.italic ? { italic: await read(files.italic) } : {}),
    };
    const [symbols, hebrew, arabic] = await Promise.all([FALLBACK_FONTS.symbols, FALLBACK_FONTS.hebrew, FALLBACK_FONTS.arabic].map((u) => readFile(u)));
    const fallbacks: FontBytes[] = [symbols!, hebrew!, arabic!];
    const layout = createLayout({ ...job.layout, cellWidth: cellWidthOf(fonts.regular, job.layout.fontSize ?? 14) });
    const theme: Theme = THEMES[job.theme];
    const skia = await loadSkia([files.regular, ...(files.bold ? [files.bold] : []), ...(files.italic ? [files.italic] : [])]);
    if (job.renderer === 'canvas') {
        if (!skia) throw new Error('--renderer canvas needs skia-canvas: npm install skia-canvas');
        return { layout, renderer: createCanvasRenderer(layout, { theme, createCanvas: skia, family: SKIA_FAMILY }), platform: true };
    }
    const shaper = hasArabic(job.log) ? await createArabicShaper([fonts.regular, arabic!]) : undefined;
    const atlas = createAtlasRenderer(layout, {
        theme,
        fonts,
        fallbacks,
        ...(skia ? { platformGlyph: createPlatformGlyph(skia, SKIA_FAMILY) } : {}),
        ...(shaper ? { shaper } : {}),
    });
    return { layout, renderer: atlas, atlas, platform: Boolean(skia) };
};

/** The worker thread: prepare once, then encode the segments it is sent. */
export const workerMain = async (job: Job, port: MessagePort) => {
    const ready = prepare(job);
    port.on('message', async (msg: { seg: [number, number]; palette: Rgb[] }) => {
        try {
            const p = await ready;
            const r = encodeSegment(job.log, job.playback, p.layout, p.renderer, msg.palette, msg.seg);
            port.postMessage({ ...r, missing: p.atlas ? [...p.atlas.stats.missing.keys()] : [] }, [r.bytes.buffer as ArrayBuffer]);
        } catch (e) {
            port.postMessage({ error: e instanceof Error ? e.message : String(e) });
        }
    });
};

export interface Io {
    stdout: { write(s: string): unknown };
    stderr: { write(s: string): unknown; isTTY?: boolean };
    stdin?: AsyncIterable<Buffer | string> | Iterable<Buffer | string>;
}

const mb = (n: number) => `${(n / 1048576).toFixed(1)} MB`;
const minutes = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60_000).toFixed(1)} min`);

/** The command. `workerUrl`: the script worker threads run (the built bin); without it, everything runs in-process. */
export const run = async (argv: string[], io: Io, opts: { workerUrl?: URL } = {}): Promise<number> => {
    let args;
    try {
        args = parseArgs({
            args: argv,
            allowPositionals: true,
            options: {
                out: { type: 'string', short: 'o' },
                turns: { type: 'string' },
                renderer: { type: 'string' },
                dir: { type: 'string' },
                theme: { type: 'string' },
                font: { type: 'string' },
                'font-file': { type: 'string' },
                'font-file-bold': { type: 'string' },
                'font-file-italic': { type: 'string' },
                cols: { type: 'string' },
                rows: { type: 'string' },
                'font-size': { type: 'string' },
                fps: { type: 'string' },
                speed: { type: 'string' },
                title: { type: 'string' },
                'no-title-bar': { type: 'boolean' },
                'max-mb': { type: 'string' },
                jobs: { type: 'string' },
                quiet: { type: 'boolean', short: 'q' },
                help: { type: 'boolean', short: 'h' },
            },
        });
    } catch (e) {
        io.stderr.write(`${e instanceof Error ? e.message : e}\n\n${USAGE}`);
        return 2;
    }
    const o = args.values;
    if (o.help) {
        io.stdout.write(USAGE);
        return 0;
    }
    const usage = (msg: string) => {
        io.stderr.write(`conversationjs-export: ${msg}\n\n${USAGE}`);
        return 2;
    };
    const [input] = args.positionals;
    if (!input) return usage('no log given');
    if (!o.out) return usage('no output file (-o)');
    const int = (v: string | undefined, name: string, min = 1) => {
        if (v === undefined) return undefined;
        const n = Number(v);
        if (!Number.isFinite(n) || n < min) throw new Error(`--${name} must be a number ≥ ${min}`);
        return n;
    };
    const oneOf = <T extends string>(v: string | undefined, name: string, allowed: readonly T[]): T | undefined => {
        if (v === undefined) return undefined;
        if (!allowed.includes(v as T)) throw new Error(`--${name} must be one of ${allowed.join(', ')}`);
        return v as T;
    };
    let job: Job;
    let maxBytes: number | undefined;
    let jobs: number;
    try {
        const turns = o.turns === undefined ? 30 : o.turns === 'all' ? 'all' : int(o.turns, 'turns')!;
        const fileFont = o['font-file'];
        job = {
            log: input === '-' ? await readAll(io.stdin) : await readFile(input, 'utf8'),
            playback: { turns, fps: int(o.fps, 'fps') ?? 10, player: { speed: int(o.speed, 'speed', 0.01) ?? 1 } },
            layout: {
                cols: int(o.cols, 'cols', 20) ?? 100,
                rows: int(o.rows, 'rows', 4) ?? 22,
                fontSize: int(o['font-size'], 'font-size', 6) ?? 14,
                chrome: !o['no-title-bar'],
                title: o.title ?? 'claude',
                dir: oneOf(o.dir, 'dir', ['ltr', 'rtl', 'auto'] as const) ?? 'ltr',
            },
            theme: oneOf(o.theme, 'theme', ['dark', 'light'] as const) ?? 'dark',
            renderer: oneOf(o.renderer, 'renderer', ['atlas', 'canvas'] as const) ?? 'atlas',
            font: fileFont
                ? {
                      files: {
                          regular: fileFont,
                          ...(o['font-file-bold'] ? { bold: o['font-file-bold'] } : {}),
                          ...(o['font-file-italic'] ? { italic: o['font-file-italic'] } : {}),
                      },
                  }
                : { bundled: oneOf(o.font, 'font', Object.keys(BUNDLED_FONTS) as BundledFontName[]) ?? 'dejavu-sans-mono' },
        };
        const max = int(o['max-mb'], 'max-mb', 0.01);
        maxBytes = max === undefined ? undefined : max * 1048576;
        jobs = int(o.jobs, 'jobs') ?? Math.min(8, Math.max(1, availableParallelism() - 1));
    } catch (e) {
        return usage(e instanceof Error ? e.message : String(e));
    }

    const t0 = performance.now();
    const say = (s: string) => !o.quiet && io.stderr.write(s);
    try {
        const main = await prepare(job);
        const playback = openPlayback(job.log, job.playback);
        const keys = frameKeys(playback);
        const segs = planSegments(keys, 600);
        const palette = main.atlas ? main.atlas.palette.colors : samplePalette(job.log, job.playback, main.layout, main.renderer);
        say(
            `${input === '-' ? 'stdin' : input}: ${playback.turns} turns, ${playback.animated === playback.turns ? 'all' : `the last ${playback.animated}`} animated, ${minutes(playback.player.duration)} of playback, ${main.layout.width}×${main.layout.height}\n`,
        );
        const results: SegmentResult[] = new Array(segs.length);
        const missing = new Set<string>(main.atlas ? [...main.atlas.stats.missing.keys()] : []);
        let bytes = 0;
        let done = 0;
        const progress = () => {
            if (io.stderr.isTTY) say(`\r  ${done}/${segs.length} segments, ${mb(bytes)}   `);
        };
        const tooBig = () => maxBytes !== undefined && bytes > maxBytes;
        const workers = opts.workerUrl ? Math.min(jobs, segs.length) : 1;
        if (workers <= 1) {
            for (const [i, seg] of segs.entries()) {
                results[i] = encodeSegment(job.log, job.playback, main.layout, main.renderer, palette, seg);
                bytes += results[i]!.bytes.length;
                done += 1;
                progress();
                if (tooBig()) break;
            }
            for (const m of main.atlas?.stats.missing.keys() ?? []) missing.add(m);
        } else {
            const pool = Array.from({ length: workers }, () => new Worker(opts.workerUrl!, { workerData: job }));
            let next = 0;
            try {
                await Promise.all(
                    pool.map(async (w) => {
                        while (next < segs.length && !tooBig()) {
                            const i = next++;
                            const r = await new Promise<SegmentResult & { missing: string[]; error?: string }>((resolve, reject) => {
                                w.once('message', resolve);
                                w.once('error', reject);
                                w.postMessage({ seg: segs[i], palette });
                            });
                            if (r.error) throw new Error(r.error);
                            results[i] = r;
                            for (const m of r.missing) missing.add(m);
                            bytes += r.bytes.length;
                            done += 1;
                            progress();
                        }
                    }),
                );
            } finally {
                await Promise.all(pool.map((w) => w.terminate()));
            }
        }
        if (io.stderr.isTTY) say('\r');
        if (tooBig()) {
            io.stderr.write(
                `conversationjs-export: the GIF passed ${mb(maxBytes!)}; try fewer --turns, a smaller --cols/--rows or --font-size, or a higher --speed\n`,
            );
            return 3;
        }
        const gif = assembleGif(
            main.layout.width,
            main.layout.height,
            palette,
            results.map((r) => r.bytes),
        );
        await writeFile(o.out, gif);
        const frames = results.reduce((n, r) => n + r.frames, 0);
        say(
            `Wrote ${o.out}: ${mb(gif.length)}, ${frames.toLocaleString('en')} frames, in ${((performance.now() - t0) / 1000).toFixed(1)} s (${workers} ${workers === 1 ? 'thread' : 'threads'})\n`,
        );
        if (missing.size) {
            say(
                `Drawn as boxes (no font here has them${main.platform ? '' : '; installing skia-canvas lets the system draw them'}): ${[...missing].join(' ')}\n`,
            );
        }
        return 0;
    } catch (e) {
        io.stderr.write(`conversationjs-export: ${e instanceof Error ? e.message : String(e)}\n`);
        return 1;
    }
};

const readAll = async (stdin: AsyncIterable<Buffer | string> | Iterable<Buffer | string> | undefined): Promise<string> => {
    if (!stdin) throw new Error('no stdin');
    let s = '';
    for await (const chunk of stdin) s += chunk.toString();
    return s;
};
