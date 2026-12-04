import { solidColor, type Theme, type ThemeColors } from '@conversationjs/core';

/*
  The atlas's palette is exact: the theme's colours, and each foreground over each background at LEVELS - 1 steps
  of coverage, so every pixel's palette index is known with no colour search. The entries left of a GIF's 256 hold a
  fixed colour grid for colour glyphs (emoji), matched by nearest colour, so the palette never depends on the frames.
*/

export const LEVELS = 10;
export type Rgb = [number, number, number];

/** Which foregrounds the terminal draws on which backgrounds. */
export const PAIRS: Partial<Record<keyof ThemeColors, (keyof ThemeColors)[]>> = {
    bg: ['fg', 'dim', 'accent', 'success', 'error', 'code', 'border'],
    promptBg: ['fg', 'dim', 'code', 'error', 'success', 'accent'],
    addBg: ['fg', 'dim', 'success', 'code', 'error'],
    delBg: ['fg', 'dim', 'error', 'code', 'success'],
    titlebarBg: ['dim', 'border'],
};

export interface Palette {
    /** 256 colours, for the GIF. */
    colors: Rgb[];
    /** How many of them are the theme's (the rest: the colour grid, then padding). */
    themeColors: number;
    /** A background's index. */
    base: Partial<Record<keyof ThemeColors, number>>;
    /** `${fg}|${bg}` → the index of each coverage level, 0 (the background) to LEVELS - 1 (the foreground). */
    ramp: Map<string, Uint8Array>;
    /** A theme colour as RGB (translucent ones laid over the background). */
    rgb: (key: keyof ThemeColors) => Rgb;
    /** The nearest palette entry to a colour (cached). */
    nearest: (r: number, g: number, b: number) => number;
}

export const buildPalette = (theme: Theme): Palette => {
    const colors: Rgb[] = [];
    const byRgb = new Map<string, number>();
    const add = (c: Rgb) => {
        const k = c.join(',');
        let i = byRgb.get(k);
        if (i === undefined) {
            byRgb.set(k, (i = colors.length));
            colors.push(c);
        }
        return i;
    };
    const rgb = (key: keyof ThemeColors): Rgb => solidColor(theme.colors[key], theme.colors.bg);
    const base: Palette['base'] = {};
    for (const bg of Object.keys(PAIRS) as (keyof ThemeColors)[]) base[bg] = add(rgb(bg));
    const ramp = new Map<string, Uint8Array>();
    for (const [bg, fgs] of Object.entries(PAIRS) as [keyof ThemeColors, (keyof ThemeColors)[]][]) {
        const B = rgb(bg);
        for (const fg of fgs) {
            const F = rgb(fg);
            const row = new Uint8Array(LEVELS);
            for (let l = 0; l < LEVELS; l += 1) row[l] = add(B.map((b, i) => Math.round(b + ((F[i]! - b) * l) / (LEVELS - 1))) as Rgb);
            ramp.set(`${fg}|${bg}`, row);
        }
    }
    const themeColors = colors.length;
    // At least 32 entries stay for colour glyphs.
    if (themeColors > 224) throw new Error(`the theme needs ${themeColors} colours; a GIF has 256, and emoji need some`);
    // A warm-heavy grid for emoji (mostly yellows, oranges, reds, skin tones).
    for (const r of [0, 96, 160, 208, 255]) for (const g of [0, 80, 150, 200, 240]) for (const b of [0, 90, 180, 255]) if (colors.length < 256) add([r, g, b]);
    while (colors.length < 256) colors.push([0, 0, 0]);
    const cache = new Map<number, number>();
    const nearest = (r: number, g: number, b: number) => {
        const k = (r << 16) | (g << 8) | b;
        let found = cache.get(k);
        if (found !== undefined) return found;
        let best = Infinity;
        found = 0;
        for (let j = 0; j < colors.length; j += 1) {
            const p = colors[j]!;
            const d = 2 * (p[0] - r) ** 2 + 4 * (p[1] - g) ** 2 + 3 * (p[2] - b) ** 2;
            if (d < best) {
                best = d;
                found = j;
            }
        }
        cache.set(k, found);
        return found;
    };
    return { colors, themeColors, base, ramp, rgb, nearest };
};
