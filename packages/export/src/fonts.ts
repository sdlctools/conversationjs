import opentype, { type Font } from 'opentype.js';

/*
  Fonts: bytes in, so the same code runs in Node and in a browser Worker. The bundled fonts sit in the package's
  `fonts/` folder; their URLs are written out literally so bundlers can find them (see fonts/README.md for licences).
*/

export type FontBytes = ArrayBuffer | Uint8Array;

/** A font family's files: regular, and optionally bold and italic (a missing style falls back to regular). */
export interface FontSet {
    regular: FontBytes;
    bold?: FontBytes;
    italic?: FontBytes;
}

const toArrayBuffer = (bytes: FontBytes): ArrayBuffer =>
    bytes instanceof ArrayBuffer ? bytes : (bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);

export const parseFont = (bytes: FontBytes): Font => opentype.parse(toArrayBuffer(bytes));

/** A cell's width for a font at a size: its advance rounded up to whole pixels, as terminals do. */
export const cellWidthOf = (bytes: FontBytes | Font, fontSize: number): number => {
    const font = 'unitsPerEm' in bytes ? bytes : parseFont(bytes);
    return Math.ceil(((font.charToGlyph('M').advanceWidth ?? font.unitsPerEm * 0.6) * fontSize) / font.unitsPerEm);
};

/** The fonts we bundle, by name. */
export const BUNDLED_FONTS = {
    'dejavu-sans-mono': {
        regular: new URL('../fonts/DejaVuSansMono.ttf', import.meta.url),
        bold: new URL('../fonts/DejaVuSansMono-Bold.ttf', import.meta.url),
        italic: new URL('../fonts/DejaVuSansMono-Oblique.ttf', import.meta.url),
    },
    'jetbrains-mono': {
        regular: new URL('../fonts/JetBrainsMono-Regular.ttf', import.meta.url),
        bold: new URL('../fonts/JetBrainsMono-Bold.ttf', import.meta.url),
        italic: new URL('../fonts/JetBrainsMono-Italic.ttf', import.meta.url),
    },
} as const;
export type BundledFontName = keyof typeof BUNDLED_FONTS;

/** The fallbacks behind any font, in order: Claude Code's symbols, then scripts monospace fonts rarely have. */
export const FALLBACK_FONTS = {
    symbols: new URL('../fonts/DejaVuSansMono.ttf', import.meta.url),
    hebrew: new URL('../fonts/NotoSansHebrew-Regular.ttf', import.meta.url),
    arabic: new URL('../fonts/NotoSansArabic-Regular.ttf', import.meta.url),
} as const;

/** Load a bundled family and the fallbacks with the platform's reader (`fs.readFile` in Node, `fetch` in a browser). */
export const loadBundledFonts = async (name: BundledFontName, read: (url: URL) => Promise<FontBytes>) => {
    const f = BUNDLED_FONTS[name];
    const [regular, bold, italic, symbols, hebrew, arabic] = await Promise.all(
        [f.regular, f.bold, f.italic, FALLBACK_FONTS.symbols, FALLBACK_FONTS.hebrew, FALLBACK_FONTS.arabic].map(read),
    );
    return { fonts: { regular: regular!, bold: bold!, italic: italic! } satisfies FontSet, fallbacks: [symbols!, hebrew!, arabic!], arabic: arabic! };
};
