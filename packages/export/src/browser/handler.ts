import { THEMES } from '@conversationjs/core';
import { cellWidthOf, type FontBytes, type FontSet } from '../fonts';
import { createLayout, type Layout, type LayoutOptions } from '../layout';
import { createAtlasRenderer } from '../render/atlas';
import { createCanvasRenderer, createPlatformGlyph, type CreateCanvas } from '../render/canvas';
import { createArabicShaper } from '../render/shaper';
import { hasArabic } from '../text/arabic';
import { encodeSegment, type FrameRenderer, type PlaybackOptions } from '../frames';
import type { Rgb } from '../render/palette';

/*
  What a browser export worker does, as a plain message handler: prepare the renderer once (fonts as bytes, a
  FontFace for the canvas and the platform fallback, HarfBuzz only for Arabic), then encode the segments it is sent.
  The real Worker (worker.ts) wraps it; tests run it in-process.
*/

export interface WorkerJob {
    log: string;
    playback: PlaybackOptions;
    layout: LayoutOptions;
    theme: 'dark' | 'light';
    renderer: 'atlas' | 'canvas';
    fonts: FontSet;
    /** Behind the chosen font: the symbols font, Hebrew, Arabic. */
    fallbacks: FontBytes[];
    arabic: FontBytes;
}

export type WorkerRequest = { type: 'job'; job: WorkerJob } | { type: 'segment'; seg: [number, number]; palette: Rgb[] };
export type WorkerReply =
    { type: 'segment'; bytes: Uint8Array; frames: number; drawMs: number; encodeMs: number; missing: string[] } | { type: 'error'; message: string };

export const FAMILY = 'conversationjs-export';

/** In a Worker or a page: register the job's fonts as FontFaces, for the canvas and the platform fallback. */
const registerFontFaces = async (fonts: FontSet) => {
    const scope = globalThis as unknown as { FontFace?: typeof FontFace; fonts?: FontFaceSet; document?: { fonts?: FontFaceSet } };
    // A Worker's font set is `self.fonts`; a page's is `document.fonts`.
    const set = scope.fonts ?? scope.document?.fonts;
    if (!scope.FontFace || !set) return false;
    for (const [bytes, desc] of [
        [fonts.regular, {}],
        [fonts.bold, { weight: 'bold' }],
        [fonts.italic, { style: 'italic' }],
    ] as const) {
        if (!bytes) continue;
        const face = new scope.FontFace(FAMILY, bytes as ArrayBuffer, desc);
        await face.load();
        set.add(face);
    }
    return true;
};

export interface Prepared {
    layout: Layout;
    renderer: FrameRenderer;
    missing: () => string[];
}

export const prepareJob = async (job: WorkerJob): Promise<Prepared> => {
    const layout = createLayout({ ...job.layout, cellWidth: job.layout.cellWidth || cellWidthOf(job.fonts.regular, job.layout.fontSize ?? 14) });
    const theme = THEMES[job.theme];
    const OC = (globalThis as unknown as { OffscreenCanvas?: new (w: number, h: number) => unknown }).OffscreenCanvas;
    const createCanvas: CreateCanvas | undefined = OC && (await registerFontFaces(job.fonts)) ? (w, h) => new OC(w, h) as ReturnType<CreateCanvas> : undefined;
    if (job.renderer === 'canvas') {
        if (!createCanvas) throw new Error('the canvas renderer needs OffscreenCanvas and FontFace');
        return { layout, renderer: createCanvasRenderer(layout, { theme, createCanvas, family: FAMILY }), missing: () => [] };
    }
    const shaper = hasArabic(job.log) ? await createArabicShaper([job.fonts.regular, job.arabic]) : undefined;
    const atlas = createAtlasRenderer(layout, {
        theme,
        fonts: job.fonts,
        fallbacks: job.fallbacks,
        ...(createCanvas ? { platformGlyph: createPlatformGlyph(createCanvas, FAMILY) } : {}),
        ...(shaper ? { shaper } : {}),
    });
    return { layout, renderer: atlas, missing: () => [...atlas.stats.missing.keys()] };
};

/** A worker's message handler: `post` sends a reply (with transferables). */
export const createHandler = (post: (reply: WorkerReply, transfer?: Transferable[]) => void) => {
    let job: WorkerJob | undefined;
    let ready: Promise<Prepared> | undefined;
    return async (req: WorkerRequest) => {
        try {
            if (req.type === 'job') {
                job = req.job;
                ready = prepareJob(job);
                return;
            }
            if (!job || !ready) throw new Error('a segment before the job');
            const p = await ready;
            const r = encodeSegment(job.log, job.playback, p.layout, p.renderer, req.palette, req.seg);
            post({ type: 'segment', ...r, missing: p.missing() }, [r.bytes.buffer as ArrayBuffer]);
        } catch (e) {
            post({ type: 'error', message: e instanceof Error ? e.message : String(e) });
        }
    };
};
