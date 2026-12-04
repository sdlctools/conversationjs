import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { Frame, Line } from '@conversationjs/core';
import type { DrawOp, Layout } from '../src/layout';

export const FONTS_DIR = resolve(__dirname, '../fonts');
export const font = (file: string) => readFileSync(resolve(FONTS_DIR, file));
export const DEJAVU = { regular: font('DejaVuSansMono.ttf'), bold: font('DejaVuSansMono-Bold.ttf'), italic: font('DejaVuSansMono-Oblique.ttf') };
export const NOTO_HEBREW = font('NotoSansHebrew-Regular.ttf');
export const NOTO_ARABIC = font('NotoSansArabic-Regular.ttf');
export const SAMPLE = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');

export const textLines = (lines: readonly string[], kind: Line['kind'] = 'text'): Frame => ({
    committed: lines.map((t) => ({ kind, first: true, spans: [{ text: t }] })),
    committedCount: lines.length,
    transient: [],
    status: { kind: 'idle' },
    input: '',
    cursor: false,
    blinkOn: true,
    tokens: undefined,
    key: '',
});

/** The glyph ops of each row as a string, as they'd be read left to right on screen (spaces for empty cells). */
export const screenText = (ops: readonly DrawOp[], L: Layout): string[] => {
    const rows = new Map<number, { x: number; g: string; w: number }[]>();
    for (const o of ops) if (o.t === 'glyph') (rows.get(o.y) ?? rows.set(o.y, []).get(o.y)!).push(o);
    return [...rows.entries()]
        .sort(([a], [b]) => a - b)
        .map(([, r]) => {
            r.sort((a, b) => a.x - b.x);
            let s = '';
            let col = 0;
            for (const o of r) {
                const c = Math.round((o.x - L.padX) / L.cellWidth);
                s += ' '.repeat(Math.max(0, c - col)) + o.g;
                col = c + o.w;
            }
            return s;
        });
};

/** The first cell (from the left) a row's glyphs start at. */
export const firstCol = (ops: readonly DrawOp[], L: Layout, y: number) =>
    Math.min(...ops.filter((o): o is Extract<DrawOp, { t: 'glyph' }> => o.t === 'glyph' && o.y === y).map((o) => Math.round((o.x - L.padX) / L.cellWidth)));

/** FNV-1a over a frame's pixels: equal hashes mean the same bytes. */
export const hash = (px: Uint8Array | Uint8ClampedArray) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < px.length; i += 1) h = Math.imul(h ^ px[i]!, 0x01000193);
    return (h >>> 0).toString(16).padStart(8, '0');
};
