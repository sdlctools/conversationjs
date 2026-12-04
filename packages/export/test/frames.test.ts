import { describe, expect, it } from 'vitest';
import { scriptToJsonl, THEMES } from '@conversationjs/core';
import { createLayout, frameOps } from '../src/layout';
import { cellWidthOf } from '../src/fonts';
import { createAtlasRenderer } from '../src/render/atlas';
import { createCanvasRenderer } from '../src/render/canvas';
import { assembleGif, encodeGif, encodeSegment, frameKeys, openPlayback, planSegments, samplePalette } from '../src/frames';
import { DEJAVU, FONTS_DIR, SAMPLE } from './helpers';
import { decodeGif } from './gif-decode';

const skia = await import('skia-canvas').catch(() => undefined);
const layout = createLayout({ cellWidth: cellWidthOf(DEJAVU.regular, 14), cols: 80, rows: 14 });
const atlas = () => createAtlasRenderer(layout, { theme: THEMES.dark, fonts: DEJAVU });

describe('turns', () => {
    const log = scriptToJsonl({
        turns: [1, 2, 3].map((n) => ({ prompt: `prompt ${n}`, steps: [{ say: `answer ${n}` }] })),
    });
    it('counts turns and animates the last N; with N or fewer, all', () => {
        expect(openPlayback(log, { turns: 2 })).toMatchObject({ turns: 3, animated: 2 });
        expect(openPlayback(log, { turns: 30 })).toMatchObject({ turns: 3, animated: 3 });
        expect(openPlayback(log, { turns: 'all' })).toMatchObject({ turns: 3, animated: 3 });
    });
    it('prints the turns before the range at once: a shorter playback', () => {
        expect(openPlayback(log, { turns: 1 }).player.duration).toBeLessThan(openPlayback(log, { turns: 'all' }).player.duration);
    });
});

describe('the GIF', () => {
    it('decodes to the frames the renderer drew: full first frame, then changed rectangles, looping', () => {
        const r = atlas();
        const gif = decodeGif(encodeGif(SAMPLE, {}, layout, r, r.palette.colors));
        expect([gif.width, gif.height]).toEqual([layout.width, layout.height]);
        expect(gif.loop).toBe(0);
        expect(gif.palette).toHaveLength(256);
        expect(gif.frames[0]).toMatchObject({ x: 0, y: 0, w: layout.width, h: layout.height });
        expect(gif.frames.length).toBeGreaterThan(200);
        // Most frames are a small part of the image.
        const small = gif.frames.filter((f) => f.w * f.h < (layout.width * layout.height) / 4).length;
        expect(small / gif.frames.length).toBeGreaterThan(0.5);
        // The last frame shows the end of the session, pixel for pixel.
        // (Stepped as the encoder steps: the cursor blinks on the clock, so the time matters.)
        const { player, step } = openPlayback(SAMPLE);
        while (player.position < player.duration) player.advance(step);
        expect(gif.frames.at(-1)!.composite).toEqual(atlas().draw(frameOps(player.frame(), layout)));
        // The delays add up to the playback (each rounded to 10 ms).
        const total = gif.frames.reduce((n, f) => n + f.delayMs, 0);
        expect(Math.abs(total - player.duration)).toBeLessThan(gif.frames.length * 10 + 200);
    });

    it('in segments, joined: the same bytes as one pass', () => {
        const r = atlas();
        const one = encodeGif(SAMPLE, {}, layout, r, r.palette.colors);
        const keys = frameKeys(openPlayback(SAMPLE));
        const segs = planSegments(keys, 40);
        expect(segs.length).toBeGreaterThan(3);
        const parts = segs.map((s) => encodeSegment(SAMPLE, {}, layout, atlas(), r.palette.colors, s).bytes);
        expect(assembleGif(layout.width, layout.height, r.palette.colors, parts)).toEqual(one);
    });

    it.skipIf(!skia)('with the canvas renderer: a sampled palette, and a GIF that decodes', () => {
        skia!.FontLibrary.use('DejaVu Sans Mono', [`${FONTS_DIR}/DejaVuSansMono.ttf`, `${FONTS_DIR}/DejaVuSansMono-Bold.ttf`]);
        const r = createCanvasRenderer(layout, { theme: THEMES.dark, createCanvas: (w, h) => new skia!.Canvas(w, h), family: 'DejaVu Sans Mono' });
        const palette = samplePalette(SAMPLE, {}, layout, r);
        expect(palette).toHaveLength(256);
        const gif = decodeGif(encodeGif(SAMPLE, {}, layout, r, palette));
        expect(gif.frames.length).toBeGreaterThan(200);
    });
});
