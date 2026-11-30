import { describe, expect, it } from 'vitest';
import { createPlayer, type Frame } from '@conversationjs/core';
import { createLayout, frameOps, type DrawOp } from '../src/layout';
import { SAMPLE, screenText, textLines, firstCol } from './helpers';

const L = (o: Parameters<typeof createLayout>[0] extends infer T ? Partial<T> : never = {}) =>
    createLayout({ cellWidth: 9, cols: 60, rows: 6, chrome: false, ...o });
const glyphs = (ops: DrawOp[]) => ops.filter((o): o is Extract<DrawOp, { t: 'glyph' }> => o.t === 'glyph');
const rowYs = (ops: DrawOp[]) => [...new Set(glyphs(ops).map((o) => o.y))].sort((a, b) => a - b);

describe('layout', () => {
    it('draws the sample session bottom-aligned, with its gutters', () => {
        const p = createPlayer({ loop: false });
        p.write(SAMPLE);
        p.end();
        p.advance(p.duration + 1);
        const layout = L({ cols: 100, rows: 22 });
        const text = screenText(frameOps(p.frame(), layout), layout);
        expect(text.some((r) => r.startsWith('● Bash(npx stepline test import-product-images)'))).toBe(true);
        expect(text.some((r) => /^ {2}⎿ +✓ 4 passed/.test(r))).toBe(true);
        expect(text.at(-1)).toMatch(/^❯/);
        expect(text.at(-2)!.trim()).toBe('29172 tokens');
    });

    it('wraps at spaces, by cells (wide characters count two)', () => {
        const layout = L({ cols: 12 });
        const text = screenText(frameOps(textLines(['漢字 漢字 漢字 abc']), layout), layout);
        expect(text.slice(0, 2)).toEqual(['● 漢字 漢字', '  漢字 abc']);
    });

    it("'ltr': a Hebrew line reads right to left inside a left-aligned row", () => {
        const layout = L();
        const ops = frameOps(textLines(['שלום עולם']), layout);
        expect(screenText(ops, layout)[0]).toBe('● םלוע םולש');
    });

    it("'rtl': every line starts at the right edge, gutter included; a diff's line number still reads 12", () => {
        const layout = L({ dir: 'rtl' });
        const frame: Frame = {
            ...textLines(['Hello world']),
            committed: [
                { kind: 'text', first: true, spans: [{ text: 'Hello world' }] },
                { kind: 'diff-add', spans: [{ text: 'x = 1' }], lineNo: 12 },
            ],
            committedCount: 2,
        };
        const ops = frameOps(frame, layout);
        const [helloY, diffY] = rowYs(ops);
        const hello = glyphs(ops).filter((o) => o.y === helloY);
        // The bullet is in the rightmost cell, the text to its left.
        expect(Math.max(...hello.map((o) => o.x))).toBe(layout.padX + (layout.cols - 1) * layout.cellWidth);
        expect(hello.find((o) => o.g === '●')!.x).toBe(layout.padX + (layout.cols - 1) * layout.cellWidth);
        const text = screenText(ops, layout);
        expect(text[0]!.trimStart()).toBe('Hello world ●');
        expect(text[1]).toContain('12');
        // The window's text reads as the browser shows it, and the prompt mark is mirrored.
        const rtlFrame = frameOps({ ...frame, tokens: 29172 }, layout);
        expect(screenText(rtlFrame, layout).some((r) => r.trim() === 'tokens 29172')).toBe(true);
        expect(screenText(rtlFrame, layout).at(-1)!.trim()).toBe('❮');
        expect(firstCol(ops, layout, diffY!)).toBeGreaterThan(30);
    });

    it("'auto': an Arabic line at the right edge, an English one at the left, in the same frame", () => {
        const layout = L({ dir: 'auto' });
        const ops = frameOps(textLines(['مرحبا بالعالم', 'Hello']), layout);
        const [arabicY, englishY] = rowYs(ops);
        expect(firstCol(ops, layout, englishY!)).toBe(0);
        expect(firstCol(ops, layout, arabicY!)).toBeGreaterThan(30);
        // The window stays left to right under 'auto': the prompt's ❯ at the left.
        expect(screenText(ops, layout).at(-1)).toBe('❯');
    });

    it('merges Arabic words for the shaper, with their cells', () => {
        const layout = L();
        const words = glyphs(frameOps(textLines(['مرحبا بالعالم']), layout)).filter((o) => o.word);
        expect(words.map((o) => [o.g, o.w])).toEqual([
            ['بالعالم', 7],
            ['مرحبا', 5],
        ]);
    });

    it('types an Arabic prompt right to left, the cursor after it', () => {
        const layout = L({ dir: 'auto' });
        const frame: Frame = { ...textLines([]), input: 'مرحبا', cursor: true };
        const box = glyphs(frameOps(frame, layout)).filter((o) => o.y === layout.box.y + 2);
        const word = box.find((o) => o.word)!;
        const cursor = box.find((o) => o.g === '▌')!;
        expect(word.g).toBe('مرحبا');
        // 'auto' and an Arabic prompt: the box starts at the right; the cursor follows the text, to its left.
        expect(cursor.x).toBeLessThan(word.x);
    });
});
