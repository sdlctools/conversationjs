/**
 * **The categorical series colours** — eight slots, one per series in a chart
 * (a line, a bar group, a slice of a ring). Every theme sets its own eight in
 * each scheme (`palette.series`), in the same hue order — blue, orange, aqua,
 * yellow, magenta, green, violet, red — so slot 3 is "the aqua one" whatever
 * the theme. Past eight series the slots repeat: a ninth hue invented at
 * runtime would be checked by nobody.
 *
 * A series colour is a graphic, so it holds **3:1** (WCAG 1.4.11) against the
 * page, the paper and the sunken rail in its scheme; high contrast holds
 * 4.5:1. `contrast.ts` measures every slot of every theme.
 *
 * Named slots rather than an array, because MUI turns palette *objects* into
 * CSS variables (`--mui-palette-series-s3`), which is what makes the dark
 * column apply. Read one through `seriesColor(theme, slot)` (`../theme`).
 */
export const SERIES_KEYS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'] as const;

export type SeriesKey = (typeof SERIES_KEYS)[number];
export type SeriesPalette = Record<SeriesKey, string>;

/** Eight colours, in slot order, as a palette's `series`. */
export const seriesSlots = (colours: readonly [string, string, string, string, string, string, string, string]): SeriesPalette =>
    Object.fromEntries(SERIES_KEYS.map((key, index) => [key, colours[index]])) as SeriesPalette;
