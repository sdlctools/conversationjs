import type { Theme } from '@mui/material/styles';

import { SERIES_KEYS } from '../themes/series';

/** The palette value at a dotted path (`text.secondary`, `series.s3`), or `undefined`. */
const paletteValue = (theme: Theme, key: string): string | undefined => {
    let node: unknown = theme.vars?.palette ?? theme.palette;
    for (const part of key.split('.')) {
        if (node === null || typeof node !== 'object') return undefined;
        node = (node as Record<string, unknown>)[part];
    }
    return typeof node === 'string' ? node : undefined;
};

/**
 * **A palette colour as the scheme in use has it**, for the places `sx`
 * cannot reach — an SVG's `style`, a canvas-less chart's stroke. Under the
 * app's CSS-variable theme `theme.palette` always holds the *light* values,
 * so this reads `theme.vars` (`var(--mui-palette-text-secondary)`); under a
 * one-scheme theme (the gallery's preview) it is the colour itself. A `var()`
 * resolves in `style`, never in an SVG presentation attribute (`fill="…"`).
 * An unknown path comes back as itself, so a typo shows rather than vanishes.
 */
export const paletteVar = (theme: Theme, key: string): string => paletteValue(theme, key) ?? key;

/**
 * **A series slot's colour** (`themes/series.ts`), as a CSS variable under the
 * app's theme, so it follows the colour scheme. Slots count from 0 and repeat
 * past eight; a caller that draws one thing in several charts passes the same
 * slot everywhere, so the thing keeps its colour. Outside a theme with series
 * (a bare `createTheme()` in a test) the primary colour stands in.
 */
export const seriesColor = (theme: Theme, slot: number): string => {
    const n = SERIES_KEYS.length;
    const key = SERIES_KEYS[((Math.trunc(slot) % n) + n) % n];
    return paletteValue(theme, `series.${key}`) ?? paletteVar(theme, 'primary.main');
};
