import { describe, expect, it } from 'vitest';
import { createPlayer, THEMES } from '@conversationjs/core';
import { createLayout, frameOps } from '../src/layout';
import { cellWidthOf } from '../src/fonts';
import { createAtlasRenderer } from '../src/render/atlas';
import { createCanvasRenderer, createPlatformGlyph } from '../src/render/canvas';
import { createArabicShaper } from '../src/render/shaper';
import { buildPalette } from '../src/render/palette';
import { rasterize, rect } from '../src/render/raster';
import { DEJAVU, NOTO_ARABIC, NOTO_HEBREW, SAMPLE, hash, textLines, FONTS_DIR } from './helpers';

const cellWidth = cellWidthOf(DEJAVU.regular, 14);
const sampleFrame = () => {
    const p = createPlayer({ loop: false });
    p.write(SAMPLE);
    p.end();
    p.advance(p.duration + 1);
    return p.frame();
};
const UNICODE = ['Hebrew: שלום עולם', 'CJK: 漢字テスト', 'Emoji: ✅ 💀 ℹ️', 'Symbols: ✻ ✢ ✳ ∗ ✽ · ❯ ● ⎿ ☐ ☒ ✓ ✗ ⎯⎯⎯', 'Accents: café, Ελληνικά, Привет'];
const ARABIC = ['مرحبا بالعالم — كتاب، مكتبة', 'لا إله إلا الله', 'بِسْمِ اللَّهِ الرَّحْمَٰنِ', 'می‌خواهم گزارش', 'اردو میں ٹیسٹ', 'پښتو ژبه، کوردی'];

const skia = await import('skia-canvas').catch(() => undefined);
const skiaCanvas = skia ? (w: number, h: number) => new skia.Canvas(w, h) : undefined;
skia?.FontLibrary.use('DejaVu Sans Mono', [
    `${FONTS_DIR}/DejaVuSansMono.ttf`,
    `${FONTS_DIR}/DejaVuSansMono-Bold.ttf`,
    `${FONTS_DIR}/DejaVuSansMono-Oblique.ttf`,
]);

describe('rasterizer', () => {
    it("covers a square's area exactly, and half of a pixel-straddling edge", () => {
        const cov = rasterize([rect(2, 2, 4, 3)], 10, 10);
        expect(cov.reduce((n, v) => n + v, 0)).toBeCloseTo(12, 5);
        // A shape reaching the right edge keeps its last column (box-drawing lines join across cells).
        expect([...rasterize([rect(0, 1, 4, 1)], 4, 3)]).toEqual([0, 0, 0, 0, 1, 1, 1, 1, 0, 0, 0, 0]);
        expect([...rasterize([rect(-2, 0, 9, 2)], 4, 2)].every((v) => v === 1)).toBe(true);
        const half = rasterize([rect(1.5, 0, 2, 1)], 5, 1);
        expect([...half].map((v) => +v.toFixed(2))).toEqual([0, 0.5, 1, 0.5, 0]);
    });
});

describe('palette', () => {
    it('fits each theme in a GIF, the theme colours first', () => {
        for (const theme of Object.values(THEMES)) {
            const p = buildPalette(theme);
            expect(p.colors).toHaveLength(256);
            expect(p.themeColors).toBeLessThanOrEqual(224);
            expect(p.colors[p.base.bg!]).toEqual([...p.rgb('bg')]);
        }
    });
});

describe('atlas renderer', () => {
    it('draws the sample session from the fonts alone, the same bytes every time', () => {
        const layout = createLayout({ cellWidth });
        const draw = () => createAtlasRenderer(layout, { theme: THEMES.dark, fonts: DEJAVU }).draw(frameOps(sampleFrame(), layout));
        const a = draw();
        expect(a).toHaveLength(layout.width * layout.height);
        expect(hash(a)).toBe(hash(draw()));
        // Locks the output: a change here is a change to every GIF.
        expect(hash(a)).toMatchInlineSnapshot(`"d5cc0a81"`);
    });

    it('finds Hebrew and the symbols in the fallback fonts; without a platform canvas, CJK and emoji are boxes', () => {
        const layout = createLayout({ cellWidth, rows: 6, cols: 60, chrome: false });
        const r = createAtlasRenderer(layout, { theme: THEMES.dark, fonts: DEJAVU, fallbacks: [DEJAVU.regular, NOTO_HEBREW] });
        r.draw(frameOps(textLines(UNICODE), layout));
        expect([...r.stats.missing.keys()].join('')).toBe('漢字テスト✅💀ℹ️');
        expect(r.stats.fromFallback).toBeGreaterThan(0);
    });

    it.skipIf(!skiaCanvas)('with a platform canvas, nothing is a box; emoji are pictures', () => {
        const layout = createLayout({ cellWidth, rows: 6, cols: 60, chrome: false });
        const r = createAtlasRenderer(layout, {
            theme: THEMES.dark,
            fonts: DEJAVU,
            fallbacks: [NOTO_HEBREW],
            platformGlyph: createPlatformGlyph(skiaCanvas!, 'DejaVu Sans Mono'),
        });
        r.draw(frameOps(textLines(UNICODE), layout));
        expect(r.stats.boxes).toBe(0);
        expect(r.stats.pictures).toBeGreaterThanOrEqual(3);
    });

    it('shapes Arabic words with HarfBuzz: no box, no missing glyph, the same bytes every time', async () => {
        const shaper = await createArabicShaper([DEJAVU.regular, NOTO_ARABIC]);
        const layout = createLayout({ cellWidth, rows: 7, cols: 60, chrome: false, dir: 'auto' });
        const draw = () => {
            const r = createAtlasRenderer(layout, { theme: THEMES.dark, fonts: DEJAVU, fallbacks: [NOTO_ARABIC], shaper });
            return { px: r.draw(frameOps(textLines(ARABIC), layout)), stats: r.stats };
        };
        const a = draw();
        expect(a.stats.boxes).toBe(0);
        expect(a.stats.words).toBeGreaterThanOrEqual(12);
        expect(hash(a.px)).toBe(hash(draw().px));
        expect(hash(a.px)).toMatchInlineSnapshot(`"1d958825"`);
    });

    it('draws the light theme with its own palette', () => {
        const layout = createLayout({ cellWidth, rows: 4, cols: 40 });
        const r = createAtlasRenderer(layout, { theme: THEMES.light, fonts: DEJAVU });
        const px = r.draw(frameOps(textLines(['hello']), layout));
        expect(r.palette.colors[px[layout.width * (layout.height - 2) + 2]!]).toEqual([255, 255, 255]);
    });
});

describe.skipIf(!skiaCanvas)('canvas renderer (skia-canvas)', () => {
    it('draws a frame as RGBA in the theme', () => {
        const layout = createLayout({ cellWidth, rows: 4, cols: 40 });
        const r = createCanvasRenderer(layout, { theme: THEMES.dark, createCanvas: skiaCanvas!, family: 'DejaVu Sans Mono' });
        const px = r.draw(frameOps(textLines(['hello', 'مرحبا بالعالم']), layout));
        expect(px).toHaveLength(layout.width * layout.height * 4);
        // The background, and some text.
        expect([...px.slice(0, 3)]).not.toEqual([0, 0, 0]);
        const distinct = new Set<number>();
        for (let i = 0; i < px.length; i += 4) distinct.add((px[i]! << 16) | (px[i + 1]! << 8) | px[i + 2]!);
        expect(distinct.size).toBeGreaterThan(10);
    });
});
