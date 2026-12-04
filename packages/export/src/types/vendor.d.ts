// Types for the parts of untyped dependencies this package uses.

declare module 'opentype.js' {
    export interface PathCommand {
        type: 'M' | 'L' | 'Q' | 'C' | 'Z';
        x: number;
        y: number;
        x1: number;
        y1: number;
        x2: number;
        y2: number;
    }
    export interface Path {
        commands: PathCommand[];
    }
    export interface Glyph {
        index: number;
        advanceWidth?: number;
        getPath(x: number, y: number, fontSize: number): Path;
    }
    export interface Font {
        unitsPerEm: number;
        numGlyphs: number;
        tables: Record<string, unknown>;
        charToGlyph(char: string): Glyph;
        stringToGlyphs(text: string): Glyph[];
        getPath(text: string, x: number, y: number, fontSize: number): Path;
    }
    export function parse(buffer: ArrayBuffer): Font;
    const opentype: { parse: typeof parse };
    export default opentype;
}

declare module 'bidi-js' {
    export interface EmbeddingLevels {
        levels: Uint8Array;
        paragraphs: { start: number; end: number; level: number }[];
    }
    export interface Bidi {
        getEmbeddingLevels(text: string, baseDirection?: 'ltr' | 'rtl' | 'auto'): EmbeddingLevels;
        getMirroredCharacter(char: string): string | null;
    }
    export default function bidiFactory(): Bidi;
}

declare module 'gifenc' {
    export type Palette = number[][];
    export interface Encoder {
        writeFrame(
            index: Uint8Array,
            width: number,
            height: number,
            options?: {
                palette?: Palette;
                delay?: number;
                first?: boolean;
                transparent?: boolean;
                transparentIndex?: number;
                dispose?: number;
                repeat?: number;
            },
        ): void;
        finish(): void;
        bytes(): Uint8Array;
        bytesView(): Uint8Array;
        reset(): void;
    }
    export function GIFEncoder(options?: { auto?: boolean; initialCapacity?: number }): Encoder;
    export function quantize(rgba: Uint8Array | Uint8ClampedArray, maxColors: number, options?: { format?: 'rgb565' | 'rgb444' | 'rgba4444' }): Palette;
    export function applyPalette(rgba: Uint8Array | Uint8ClampedArray, palette: Palette, format?: 'rgb565' | 'rgb444' | 'rgba4444'): Uint8Array;
    const gifenc: { GIFEncoder: typeof GIFEncoder; quantize: typeof quantize; applyPalette: typeof applyPalette };
    export default gifenc;
}
