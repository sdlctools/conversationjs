import * as gifencModule from 'gifenc';
import type { Rgb } from './render/palette';

/*
  The GIF file, written here: header, the one global palette, the loop, and each frame as a rectangle at an offset
  with its delay. gifenc does what it is best at, the LZW compression of the pixels; its frame headers (which always
  place a frame at 0,0) are replaced by ours.
*/

// gifenc's ES build exports GIFEncoder as default; its CommonJS build (what Node loads) exports an object.
type Gifenc = typeof import('gifenc');
const ns = gifencModule as unknown as Partial<Gifenc> & { default?: Gifenc | Gifenc['GIFEncoder'] };
const lib: Pick<Gifenc, 'GIFEncoder' | 'quantize'> = ns.GIFEncoder
    ? (ns as Gifenc)
    : typeof ns.default === 'function'
      ? { GIFEncoder: ns.default, quantize: (ns as Gifenc).quantize }
      : (ns.default as Gifenc);

const u16 = (n: number) => [n & 0xff, (n >> 8) & 0xff];

/** GIF89a, the logical screen, the global palette (256 colours) and the loop (0: forever). */
export const gifHeader = (width: number, height: number, palette: readonly Rgb[], loop = 0): Uint8Array => {
    if (palette.length !== 256) throw new Error('gifHeader: the palette must have 256 colours');
    const out = new Uint8Array(13 + 768 + 19);
    out.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0); // GIF89a
    // Logical screen: size; a global table of 2^(7+1) colours, 8 bits a channel; background 0; square pixels.
    out.set([...u16(width), ...u16(height), 0xf7, 0, 0], 6);
    palette.forEach((c, i) => out.set(c, 13 + i * 3));
    // NETSCAPE2.0: loop count.
    out.set([0x21, 0xff, 0x0b, ...[...'NETSCAPE2.0'].map((c) => c.charCodeAt(0)), 0x03, 0x01, ...u16(loop), 0x00], 13 + 768);
    return out;
};

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** One frame: `indices` (w × h palette indices) drawn at (x, y) over what came before, shown for `delayMs`. */
export const gifFrame = (indices: Uint8Array, rect: Rect, delayMs: number): Uint8Array => {
    const enc = lib.GIFEncoder({ auto: false });
    enc.writeFrame(indices, rect.w, rect.h, { delay: 0 });
    const raw = enc.bytesView();
    // gifenc wrote a graphic control extension (8 bytes) and an image descriptor (10 bytes); the rest is the LZW
    // minimum code size and the image data's sub-blocks.
    if (raw[0] !== 0x21 || raw[8] !== 0x2c) throw new Error('gifFrame: unexpected encoder output');
    const data = raw.subarray(18);
    const out = new Uint8Array(8 + 10 + data.length);
    // Graphic control: disposal 1 (keep this frame under the next), the delay in hundredths, no transparency.
    out.set([0x21, 0xf9, 0x04, 0x04, ...u16(Math.round(delayMs / 10)), 0x00, 0x00], 0);
    out.set([0x2c, ...u16(rect.x), ...u16(rect.y), ...u16(rect.w), ...u16(rect.h), 0x00], 8);
    out.set(data, 18);
    return out;
};

export const GIF_TRAILER = Uint8Array.of(0x3b);

export const concat = (parts: readonly Uint8Array[]): Uint8Array => {
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
        out.set(p, at);
        at += p.length;
    }
    return out;
};

/** A palette for RGBA frames (the canvas renderer): quantized from sample frames, padded to 256. */
export const quantizePalette = (samples: readonly Uint8ClampedArray[]): Rgb[] => {
    const all = new Uint8ClampedArray(samples.reduce((n, s) => n + s.length, 0));
    let at = 0;
    for (const s of samples) {
        all.set(s, at);
        at += s.length;
    }
    const p = lib.quantize(all, 256, { format: 'rgb565' }).map((c) => [c[0]!, c[1]!, c[2]!] as Rgb);
    while (p.length < 256) p.push([0, 0, 0]);
    return p;
};

/** RGBA → palette indices, nearest colour, cached per exact colour (so the same pixels always get the same index). */
export const createIndexer = (palette: readonly Rgb[]) => {
    const cache = new Map<number, number>();
    const nearest = (r: number, g: number, b: number) => {
        const k = (r << 16) | (g << 8) | b;
        let found = cache.get(k);
        if (found !== undefined) return found;
        let best = Infinity;
        found = 0;
        for (let j = 0; j < palette.length; j += 1) {
            const p = palette[j]!;
            const d = 2 * (p[0] - r) ** 2 + 4 * (p[1] - g) ** 2 + 3 * (p[2] - b) ** 2;
            if (d < best) {
                best = d;
                found = j;
            }
        }
        cache.set(k, found);
        return found;
    };
    return (rgba: Uint8ClampedArray): Uint8Array => {
        const out = new Uint8Array(rgba.length / 4);
        for (let i = 0; i < out.length; i += 1) out[i] = nearest(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!);
        return out;
    };
};
