import type { Font } from 'opentype.js';
import type { Theme } from '@conversationjs/core';
import { parseFont, type FontBytes, type FontSet } from '../fonts';
import type { ColorKey, DrawOp, Layout } from '../layout';
import { buildPalette, LEVELS, type Palette } from './palette';
import { circle, flatten, rasterize, rect, roundRect, type Contour } from './raster';
import type { WordShaper } from './shaper';

/*
  The glyph-atlas renderer (the default): each glyph is rasterized once into a coverage mask and frames are written
  as palette indices, by plain TypeScript, so a frame is the same bytes on every platform. A glyph comes from the
  first of: a drawn shape (box drawing, blocks), the chosen font, the fallback fonts in order, the platform's canvas
  (what no bundled font has: CJK, colour emoji), a box. Arabic words go to the shaper.
*/

export type Style = 'regular' | 'bold' | 'italic';

/** One cluster drawn once by the platform, white on a transparent cell (an emoji in its own colours); or null. */
export type PlatformGlyph = (g: string, cells: number, style: Style, layout: Layout) => { rgba: Uint8ClampedArray } | null;

export interface AtlasOptions {
    theme: Theme;
    fonts: FontSet;
    /** Behind the chosen font, in order (the symbols font, then script fonts). */
    fallbacks?: readonly FontBytes[];
    /** For what no font here has. Without it, those clusters are drawn as a box. */
    platformGlyph?: PlatformGlyph;
    /** For Arabic words (`createArabicShaper`). Without it, the platform draws them, or a box. */
    shaper?: WordShaper;
}

export interface AtlasStats {
    shapes: number;
    fromFont: number;
    fromFallback: number;
    fromPlatform: number;
    pictures: number;
    words: number;
    boxes: number;
    /** Clusters drawn as a box, and how often each was asked for. */
    missing: Map<string, number>;
}

export interface AtlasRenderer {
    kind: 'indexed';
    width: number;
    height: number;
    palette: Palette;
    stats: AtlasStats;
    /** Draw a frame's operations: one palette index per pixel (a new array each time). */
    draw(ops: readonly DrawOp[]): Uint8Array;
}

type Entry = { kind: 'mask'; m: Uint8Array; w: number } | { kind: 'rgba'; rgba: Uint8ClampedArray; w: number };
const VARIATION_SELECTORS = /[︎️]/gu;
const EMOJI = /\p{Emoji_Presentation}|️|‍/u;

export const createAtlasRenderer = (L: Layout, options: AtlasOptions): AtlasRenderer => {
    const main: Record<Style, Font> = { regular: parseFont(options.fonts.regular), bold: undefined!, italic: undefined! };
    main.bold = options.fonts.bold ? parseFont(options.fonts.bold) : main.regular;
    main.italic = options.fonts.italic ? parseFont(options.fonts.italic) : main.regular;
    const fallbacks = (options.fallbacks ?? []).map(parseFont);
    const palette = buildPalette(options.theme);
    const { base, ramp } = palette;
    const W = L.width;
    const H = L.height;
    const buf = new Uint8Array(W * H);
    const stats: AtlasStats = { shapes: 0, fromFont: 0, fromFallback: 0, fromPlatform: 0, pictures: 0, words: 0, boxes: 0, missing: new Map() };
    const levels = (cov: Float32Array) => {
        const m = new Uint8Array(cov.length);
        for (let i = 0; i < cov.length; i += 1) m[i] = Math.round(cov[i]! * (LEVELS - 1));
        return m;
    };

    /** Box drawing and blocks as shapes, as terminals draw them: crisp, and joined across cells, in any font. */
    const shape = (g: string, w: number, h: number): Contour[] | undefined => {
        if ([...g].length !== 1) return undefined;
        const cx = Math.floor(w / 2);
        const cy = Math.floor(h / 2);
        const hl = (x0: number, x1: number) => rect(x0, cy, x1 - x0, 1);
        const vl = (y0: number, y1: number) => rect(cx, y0, 1, y1 - y0);
        switch (g) {
            case '─':
            case '━':
            case '⎯':
                return [hl(0, w)];
            case '│':
                return [vl(0, h)];
            case '┌':
            case '╭':
                return [hl(cx, w), vl(cy, h)];
            case '┐':
            case '╮':
                return [hl(0, cx + 1), vl(cy, h)];
            case '└':
            case '╰':
                return [hl(cx, w), vl(0, cy + 1)];
            case '┘':
            case '╯':
                return [hl(0, cx + 1), vl(0, cy + 1)];
            case '├':
                return [vl(0, h), hl(cx, w)];
            case '┤':
                return [vl(0, h), hl(0, cx)];
            case '┬':
                return [hl(0, w), vl(cy, h)];
            case '┴':
                return [hl(0, w), vl(0, cy)];
            case '┼':
                return [hl(0, w), vl(0, h)];
            case '⎿': {
                // Claude Code's result marker: from about the x-height down to the baseline, then right.
                const top = L.baseline - Math.round(L.fontSize * 0.75);
                return [rect(cx - 1, top, 1, L.baseline - top), rect(cx - 1, L.baseline - 1, w - cx + 1, 1)];
            }
            case '▌':
                return [rect(0, L.baseline - Math.round(L.fontSize * 0.85), Math.ceil(w / 2), Math.round(L.fontSize * 1.05))];
            case '█':
                return [rect(0, 0, w, h)];
            default:
                return undefined;
        }
    };

    /** A cluster from a font, if every character in it (variation selectors aside) is there. */
    const fromFont = (font: Font, g: string, wpx: number): Contour[] | undefined => {
        const text = g.replace(VARIATION_SELECTORS, '');
        if (!text || ![...text].every((c) => font.charToGlyph(c).index > 0)) return undefined;
        const scale = L.fontSize / font.unitsPerEm;
        const advance = font.stringToGlyphs(text).reduce((n, gl) => n + (gl.advanceWidth ?? 0), 0) * scale;
        // A glyph wider than its cells (a proportional fallback font) is squeezed to fit.
        const fit = advance > wpx ? wpx / advance : 1;
        const size = L.fontSize * fit;
        const y = L.baseline - (fit < 1 ? (L.fontSize - size) * 0.3 : 0);
        return flatten(font.getPath(text, (wpx - advance * fit) / 2, y, size).commands);
    };

    const box = (wpx: number): Contour[] => {
        const top = L.baseline - Math.round(L.fontSize * 0.7);
        const bh = Math.round(L.fontSize * 0.7);
        return [rect(1, top, wpx - 2, bh), rect(2, top + 1, wpx - 4, bh - 2).reverse()];
    };

    const fromPlatform = (g: string, cells: number, style: Style, wpx: number): Entry | undefined => {
        const p = options.platformGlyph?.(g, cells, style, L);
        if (!p) return undefined;
        stats.fromPlatform += 1;
        // Drawn in white: an opaque pixel that isn't white is the glyph's own colour (an emoji, or a grey bitmap).
        for (let i = 0; i < p.rgba.length; i += 4) {
            if (p.rgba[i + 3]! > 128 && (p.rgba[i]! < 200 || p.rgba[i + 1]! < 200 || p.rgba[i + 2]! < 200)) {
                stats.pictures += 1;
                return { kind: 'rgba', rgba: p.rgba, w: wpx };
            }
        }
        const m = new Uint8Array(wpx * L.rowHeight);
        for (let i = 0; i < m.length; i += 1) m[i] = Math.round((p.rgba[i * 4 + 3]! / 255) * (LEVELS - 1));
        return { kind: 'mask', m, w: wpx };
    };

    const atlas = new Map<string, Entry>();
    const glyph = (g: string, cells: number, style: Style, word: boolean): Entry => {
        const key = `${style}|${word ? 'w|' : ''}${g}`;
        const hit = atlas.get(key);
        if (hit) return hit;
        const wpx = cells * L.cellWidth;
        const h = L.rowHeight;
        let e: Entry | undefined;
        if (word && options.shaper) {
            e = { kind: 'mask', m: levels(rasterize(options.shaper(g, wpx, L.baseline, L.fontSize), wpx, h)), w: wpx };
            stats.words += 1;
        } else if (EMOJI.test(g) && options.platformGlyph) {
            // Emoji presentation (✅, ℹ️, 👍🏽, ZWJ sequences): the colour path first.
            e = fromPlatform(g, cells, style, wpx);
        }
        if (!e) {
            let contours = shape(g, wpx, h);
            if (contours) stats.shapes += 1;
            if (!contours && (contours = fromFont(main[style], g, wpx) ?? (style !== 'regular' ? fromFont(main.regular, g, wpx) : undefined)))
                stats.fromFont += 1;
            if (!contours) {
                for (const f of fallbacks) if ((contours = fromFont(f, g, wpx))) break;
                if (contours) stats.fromFallback += 1;
            }
            if (contours) e = { kind: 'mask', m: levels(rasterize(contours, wpx, h)), w: wpx };
        }
        e ??= fromPlatform(g, cells, style, wpx);
        if (!e) {
            stats.boxes += 1;
            stats.missing.set(g, (stats.missing.get(g) ?? 0) + 1);
            e = { kind: 'mask', m: levels(rasterize(box(wpx), wpx, h)), w: wpx };
        }
        atlas.set(key, e);
        return e;
    };

    // The window's static parts, rasterized once.
    const shapeAt = (contours: Contour[], x: number, y: number, w: number, h: number) => ({
        x,
        y,
        w,
        h,
        m: levels(
            rasterize(
                contours.map((c) => c.map(([px, py]) => [px - x, py - y] as const)),
                w,
                h,
            ),
        ),
    });
    const b = L.box;
    const boxShape = shapeAt([roundRect(b.x, b.y, b.w, b.h, b.r), roundRect(b.x + 1, b.y + 1, b.w - 2, b.h - 2, b.r - 1, true)], b.x, b.y, b.w + 1, b.h + 1);
    const dotShapes = L.dots.map((d) => shapeAt([circle(d.cx, d.cy, d.r)], d.cx - d.r - 1, d.cy - d.r - 1, 2 * d.r + 3, 2 * d.r + 3));

    const fill = (x: number, y: number, w: number, h: number, idx: number) => {
        for (let yy = Math.max(0, y); yy < Math.min(H, y + h); yy += 1) buf.fill(idx, yy * W + Math.max(0, x), yy * W + Math.min(W, x + w));
    };
    const rampOf = (fg: ColorKey, bg: ColorKey) => ramp.get(`${fg}|${bg}`) ?? ramp.get(`${fg}|bg`) ?? ramp.get('fg|bg')!;
    const blit = (m: Uint8Array, x: number, y: number, w: number, h: number, fg: ColorKey, bg: ColorKey) => {
        const row = rampOf(fg, bg);
        for (let yy = 0; yy < h; yy += 1) {
            const Y = y + yy;
            if (Y < 0 || Y >= H) continue;
            for (let xx = 0; xx < w; xx += 1) {
                const l = m[yy * w + xx]!;
                const X = x + xx;
                if (l && X >= 0 && X < W) buf[Y * W + X] = row[l]!;
            }
        }
    };
    const blitPicture = (rgba: Uint8ClampedArray, x: number, y: number, w: number, h: number, bg: ColorKey) => {
        const B = palette.rgb(bg);
        for (let yy = 0; yy < h; yy += 1) {
            const Y = y + yy;
            if (Y < 0 || Y >= H) continue;
            for (let xx = 0; xx < w; xx += 1) {
                const i = (yy * w + xx) * 4;
                const a = rgba[i + 3]! / 255;
                const X = x + xx;
                if (a < 0.04 || X < 0 || X >= W) continue;
                buf[Y * W + X] = palette.nearest(
                    Math.round(B[0] + (rgba[i]! - B[0]) * a),
                    Math.round(B[1] + (rgba[i + 1]! - B[1]) * a),
                    Math.round(B[2] + (rgba[i + 2]! - B[2]) * a),
                );
            }
        }
    };

    const draw = (ops: readonly DrawOp[]): Uint8Array => {
        for (const op of ops) {
            if (op.t === 'rect') fill(op.x, op.y, op.w, op.h, base[op.color] ?? base.bg!);
            else if (op.t === 'chrome') {
                if (L.chrome) {
                    fill(0, 0, W, L.titleHeight, base.titlebarBg!);
                    fill(0, L.titleHeight - 1, W, 1, rampOf('border', 'titlebarBg')[LEVELS - 1]!);
                    for (const d of dotShapes) blit(d.m, d.x, d.y, d.w, d.h, 'border', 'titlebarBg');
                    const chars = [...op.title];
                    const x0 = Math.round(W / 2 - (chars.length * (L.cellWidth - 1)) / 2);
                    chars.forEach((ch, i) => {
                        if (ch === ' ') return;
                        const e = glyph(ch, 1, 'regular', false);
                        if (e.kind === 'mask')
                            blit(
                                e.m,
                                x0 + i * (L.cellWidth - 1),
                                Math.round(L.titleHeight / 2 - L.rowHeight / 2) + 1,
                                L.cellWidth,
                                L.rowHeight,
                                'dim',
                                'titlebarBg',
                            );
                    });
                }
                blit(boxShape.m, boxShape.x, boxShape.y, boxShape.w, boxShape.h, 'border', 'bg');
            } else {
                const e = glyph(op.g, op.w, op.bold ? 'bold' : op.italic ? 'italic' : 'regular', Boolean(op.word));
                if (e.kind === 'mask') blit(e.m, op.x, op.y, e.w, L.rowHeight, op.color, op.bg);
                else blitPicture(e.rgba, op.x, op.y, e.w, L.rowHeight, op.bg);
                if (op.underline) fill(op.x, op.y + L.baseline + 2, e.w, 1, rampOf(op.color, op.bg)[LEVELS - 1]!);
            }
        }
        return buf.slice();
    };
    return { kind: 'indexed', width: W, height: H, palette, stats, draw };
};
