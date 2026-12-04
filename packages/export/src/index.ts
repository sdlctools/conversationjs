/**
 * @conversationjs/export — a Claude Code session as an animated GIF, in the browser or on the command line.
 *
 * A player `Frame` is laid out on a grid of cells (`createLayout`, `frameOps`: Unicode, bidi, `dir`, Arabic words),
 * then drawn by a renderer: the glyph atlas (the default; the same bytes on every platform) or the platform's canvas.
 */
export { createLayout, frameOps, formatDuration, type Layout, type LayoutOptions, type DrawOp, type ColorKey } from './layout';
export { clusterWidth, graphemes, stringWidth } from './text/clusters';
export { resolveLevels, reorder, hasRtl, type Direction } from './text/bidi';
export { hasArabic, joiningType, joinArabicCells, mergeArabicWords } from './text/arabic';
export { BUNDLED_FONTS, FALLBACK_FONTS, cellWidthOf, loadBundledFonts, parseFont, type BundledFontName, type FontBytes, type FontSet } from './fonts';
export { createAtlasRenderer, type AtlasOptions, type AtlasRenderer, type AtlasStats, type PlatformGlyph, type Style } from './render/atlas';
export { createCanvasRenderer, createPlatformGlyph, type CanvasLike, type CanvasOptions, type CanvasRenderer, type CreateCanvas } from './render/canvas';
export { createArabicShaper, type WordShaper } from './render/shaper';
export { buildPalette, LEVELS, type Palette, type Rgb } from './render/palette';
export { rasterize } from './render/raster';
export {
    openPlayback,
    frameKeys,
    planSegments,
    encodeSegment,
    assembleGif,
    samplePalette,
    encodeGif,
    type Playback,
    type PlaybackOptions,
    type FrameRenderer,
    type SegmentResult,
} from './frames';
export { gifHeader, gifFrame, GIF_TRAILER, concat, quantizePalette, createIndexer, type Rect } from './gif';
export { exportGif, EXPORT_FONT_FAMILY, type ExportOptions, type ExportProgress, type GifExport, type WorkerLike } from './browser/export';
export { createHandler, prepareJob, type WorkerJob, type WorkerRequest, type WorkerReply } from './browser/handler';
