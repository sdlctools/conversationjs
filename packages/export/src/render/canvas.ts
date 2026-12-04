import type { Theme } from '@conversationjs/core';
import type { DrawOp, Layout } from '../layout';
import type { PlatformGlyph, Style } from './atlas';

/*
  The canvas renderer (an option, decision 7): the platform's canvas draws the text, with the platform's own text
  engine and font fallback. Any canvas with the 2D API: an OffscreenCanvas in a browser Worker, skia-canvas in Node.
  Arabic words are drawn whole, so the platform shapes them. Frames are RGBA; the encoder matches them to a palette.
*/

/** The part of a 2D context the renderer uses (OffscreenCanvas, skia-canvas and others provide it). */
export interface Context2D {
    fillStyle: unknown;
    strokeStyle: unknown;
    lineWidth: number;
    font: string;
    textBaseline: string;
    fillRect(x: number, y: number, w: number, h: number): void;
    clearRect(x: number, y: number, w: number, h: number): void;
    fillText(text: string, x: number, y: number): void;
    measureText(text: string): { width: number };
    beginPath(): void;
    arc(x: number, y: number, r: number, a0: number, a1: number): void;
    roundRect(x: number, y: number, w: number, h: number, r: number): void;
    fill(): void;
    stroke(): void;
    save(): void;
    restore(): void;
    translate(x: number, y: number): void;
    scale(x: number, y: number): void;
    getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray };
}
export interface CanvasLike {
    width: number;
    height: number;
    getContext(kind: '2d', options?: { willReadFrequently?: boolean }): unknown;
}
export type CreateCanvas = (width: number, height: number) => CanvasLike;

export interface CanvasOptions {
    theme: Theme;
    createCanvas: CreateCanvas;
    /** The font family the caller registered (FontFace in a browser, the canvas package's registry in Node). */
    family: string;
}

export interface CanvasRenderer {
    kind: 'rgba';
    width: number;
    height: number;
    draw(ops: readonly DrawOp[]): Uint8ClampedArray;
}

const ctxOf = (c: CanvasLike) => c.getContext('2d', { willReadFrequently: true }) as Context2D;

export const createCanvasRenderer = (L: Layout, options: CanvasOptions): CanvasRenderer => {
    const ctx = ctxOf(options.createCanvas(L.width, L.height));
    const T = options.theme.colors;
    const widths = new Map<string, number>();
    const fontOf = (bold?: boolean, italic?: boolean) => `${italic ? 'italic ' : ''}${bold ? 'bold ' : ''}${L.fontSize}px "${options.family}"`;
    const measure = (text: string) => {
        const k = `${ctx.font}|${text}`;
        let w = widths.get(k);
        if (w === undefined) widths.set(k, (w = ctx.measureText(text).width));
        return w;
    };
    const draw = (ops: readonly DrawOp[]): Uint8ClampedArray => {
        ctx.textBaseline = 'alphabetic';
        for (const op of ops) {
            if (op.t === 'rect') {
                ctx.fillStyle = T[op.color];
                ctx.fillRect(op.x, op.y, op.w, op.h);
            } else if (op.t === 'chrome') {
                if (L.chrome) {
                    ctx.fillStyle = T.titlebarBg;
                    ctx.fillRect(0, 0, L.width, L.titleHeight);
                    ctx.fillStyle = T.border;
                    ctx.fillRect(0, L.titleHeight - 1, L.width, 1);
                    for (const d of L.dots) {
                        ctx.beginPath();
                        ctx.arc(d.cx, d.cy, d.r, 0, Math.PI * 2);
                        ctx.fill();
                    }
                    ctx.font = `${L.fontSize - 2}px "${options.family}"`;
                    ctx.fillStyle = T.dim;
                    const chars = [...op.title];
                    const x0 = L.width / 2 - (chars.length * (L.cellWidth - 1)) / 2;
                    chars.forEach((ch, i) => ctx.fillText(ch, Math.round(x0 + i * (L.cellWidth - 1)), L.titleHeight / 2 + 4));
                }
                const b = L.box;
                ctx.strokeStyle = T.border;
                ctx.lineWidth = 1;
                ctx.beginPath();
                ctx.roundRect(b.x + 0.5, b.y + 0.5, b.w - 1, b.h - 1, b.r);
                ctx.stroke();
            } else {
                ctx.font = fontOf(op.bold, op.italic);
                ctx.fillStyle = T[op.color];
                const wpx = op.w * L.cellWidth;
                if (op.word || op.w === 2) {
                    // A whole Arabic word (the platform shapes it) or a wide cluster: centred in its cells, squeezed
                    // if wider.
                    const mw = measure(op.g);
                    const fit = mw > wpx ? wpx / mw : 1;
                    ctx.save();
                    ctx.translate(op.x + (wpx - mw * fit) / 2, op.y + L.baseline);
                    ctx.scale(fit, 1);
                    ctx.fillText(op.g, 0, 0);
                    ctx.restore();
                } else ctx.fillText(op.g, op.x, op.y + L.baseline);
                if (op.underline) ctx.fillRect(op.x, op.y + L.baseline + 2, wpx, 1);
            }
        }
        return new Uint8ClampedArray(ctx.getImageData(0, 0, L.width, L.height).data);
    };
    return { kind: 'rgba', width: L.width, height: L.height, draw };
};

/** For the atlas: one cluster drawn once by the platform, white on a transparent cell (an emoji in its colours). */
export const createPlatformGlyph = (createCanvas: CreateCanvas, family: string): PlatformGlyph => {
    let canvas: CanvasLike | undefined;
    let ctx: Context2D | undefined;
    return (g: string, cells: number, style: Style, L: Layout) => {
        const wpx = cells * L.cellWidth;
        if (!canvas || !ctx || canvas.width !== wpx || canvas.height !== L.rowHeight) {
            canvas = createCanvas(wpx, L.rowHeight);
            ctx = ctxOf(canvas);
        }
        ctx.clearRect(0, 0, wpx, L.rowHeight);
        // The family alone: the platform's own fallback finds the rest (a stack ending in sans-serif sent ZWJ
        // emoji to a font that drew a box).
        ctx.font = `${style === 'bold' ? 'bold ' : style === 'italic' ? 'italic ' : ''}${L.fontSize}px "${family}"`;
        ctx.fillStyle = '#ffffff';
        ctx.textBaseline = 'alphabetic';
        const mw = ctx.measureText(g).width;
        const fit = mw > wpx ? wpx / mw : 1;
        ctx.save();
        ctx.translate((wpx - mw * fit) / 2, L.baseline);
        ctx.scale(fit, fit);
        ctx.fillText(g, 0, 0);
        ctx.restore();
        const rgba = new Uint8ClampedArray(ctx.getImageData(0, 0, wpx, L.rowHeight).data);
        for (let i = 3; i < rgba.length; i += 4) if (rgba[i]! > 16) return { rgba };
        return null;
    };
};
