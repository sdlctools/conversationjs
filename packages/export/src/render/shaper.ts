import type { FontBytes } from '../fonts';
import { flatten, svgCommands, type Contour } from './raster';

/*
  Arabic words shaped as wholes by HarfBuzz (its WebAssembly build, harfbuzzjs; MIT): joining, the lam-alef ligature,
  vowel marks placed by the font. A word is shaped with the first font that has every glyph it needs (the chosen
  monospace font, then Noto Sans Arabic), fitted into the word's cells. Loaded with a dynamic import, and only when a
  log has Arabic-script text: a static import never finished in a Vite-served Worker (its top-level await).
*/

/** A word (logical order) → its outline, fitted into `widthPx`, its baseline at `baseline` px. */
export type WordShaper = (word: string, widthPx: number, baseline: number, fontSize: number) => Contour[];

export const createArabicShaper = async (fonts: readonly FontBytes[]): Promise<WordShaper> => {
    const hb = await import('harfbuzzjs');
    const faces = fonts.map((bytes) => {
        const face = new hb.Face(new hb.Blob(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)));
        return { font: new hb.Font(face), upem: face.upem, paths: new Map<number, string>() };
    });
    if (!faces.length) throw new Error('createArabicShaper: no fonts');
    const shapeWith = (f: (typeof faces)[number], word: string) => {
        const buffer = new hb.Buffer();
        buffer.addText(word);
        buffer.guessSegmentProperties();
        hb.shape(f.font, buffer);
        return buffer.getGlyphInfosAndPositions();
    };
    return (word, widthPx, baseline, fontSize) => {
        let f = faces[0]!;
        let glyphs = shapeWith(f, word);
        for (const next of faces.slice(1)) {
            if (glyphs.every((g) => g.codepoint !== 0)) break;
            f = next;
            glyphs = shapeWith(f, word);
        }
        const advance = glyphs.reduce((n, g) => n + (g.xAdvance ?? 0), 0);
        let s = fontSize / f.upem;
        const natural = advance * s;
        // Wider than its cells: squeezed to fit. Narrower: centred.
        if (natural > widthPx) s *= widthPx / natural;
        let x = (widthPx - advance * s) / 2;
        const contours: Contour[] = [];
        for (const g of glyphs) {
            let d = f.paths.get(g.codepoint);
            if (d === undefined) f.paths.set(g.codepoint, (d = f.font.glyphToPath(g.codepoint)));
            const ox = x + (g.xOffset ?? 0) * s;
            const oy = baseline - (g.yOffset ?? 0) * s;
            // Font units, y up → pixels, y down.
            contours.push(...flatten(svgCommands(d), (px, py) => [ox + px * s, oy - py * s]));
            x += (g.xAdvance ?? 0) * s;
        }
        return contours;
    };
};
