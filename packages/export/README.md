# @conversationjs/export

A Claude Code session as an animated GIF: the same frames as the conversationjs `Terminal`, in the browser or on
the command line. Unicode, right-to-left text (`dir: 'ltr' | 'rtl' | 'auto'`) and Arabic shaping included.

Design: `docs/design/export.md` in the repository.

## In the browser

```ts
import { exportGif } from '@conversationjs/export';

const { blob, bytes, frames } = await exportGif(logText, {
    turns: 30, // or 'all'
    dir: 'auto',
    onProgress: ({ phase, done, total }) => console.log(phase, done, total),
    signal: abortController.signal,
});
```

Segments are encoded in a pool of Web Workers (`workers`, default the processor count, at most 8); the page stays
responsive and the log never leaves the browser. The options are the command's: `turns`, `renderer`, `dir`, `theme`,
`font` (a bundled name, or your own `{ regular, bold?, italic? }` font bytes), `cols`, `rows`, `fontSize`, `fps`,
`player: { speed }`, `title`, `chrome`, `maxBytes`. In React, `useGifExport()` from `@conversationjs/react` wraps it:
`{ state, start, cancel, reset }`, with an object URL for the finished GIF.

**In Vite**, build workers as ES modules (the shaper, HarfBuzz, loads with a top-level `await`, which Vite's default
worker format can't hold), and keep the package out of dependency pre-bundling, so its font and WebAssembly files
are found next to it:

```ts
// vite.config.ts
export default defineConfig({
    worker: { format: 'es' },
    optimizeDeps: { exclude: ['@conversationjs/export', 'harfbuzzjs'] },
});
```

This applies as soon as the package is installed beside `@conversationjs/react`, which loads it on demand for
`useGifExport()`.

## On the command line

```bash
npx conversationjs-export session.jsonl -o session.gif                 # the last 30 turns
npx conversationjs-export session.jsonl -o all.gif --turns all --dir auto --theme light
conversationjs-redact session.jsonl | npx conversationjs-export - -o shared.gif   # secrets masked first
```

`--help` lists every option: turns, renderer (`atlas` or `canvas`), direction, theme, font (`dejavu-sans-mono`,
`jetbrains-mono`, or `--font-file` for your own), size, frame rate, speed, title, `--max-mb`, threads. Segments are
encoded in worker threads (the same bytes as one thread). Install `skia-canvas` alongside for `--renderer canvas`,
and for colour emoji and CJK in the default renderer (without it they are drawn as boxes, and the command says
which).

## How it draws

1. **Layout** — `createLayout()` and `frameOps(frame, layout)` turn a player `Frame` into drawing operations on a
   grid of cells: grapheme clusters 0–2 cells wide, the bidirectional algorithm per line, mirrored lines under
   `dir: 'rtl'` (or line by line under `'auto'`), Arabic words merged for shaping, wrapping at spaces.
2. **Rendering**, either:
    - `createAtlasRenderer(layout, { theme, fonts, fallbacks, platformGlyph?, shaper? })` (the default): glyphs
      rasterized once from font files by plain TypeScript, frames written as palette indices. The same bytes on every
      platform. Glyphs come from box-drawing shapes, the chosen font, the fallback fonts, then the platform's canvas
      (CJK, colour emoji), then a box.
    - `createCanvasRenderer(layout, { theme, createCanvas, family })`: the platform's canvas draws the text
      (`OffscreenCanvas` in a browser, `skia-canvas` in Node). Frames are RGBA.
3. **Arabic** — `createArabicShaper(fonts)` loads HarfBuzz (WebAssembly) and shapes Arabic words as wholes. Load it
   only when `hasArabic(text)`. See `docs/guides/arabic.md`.

4. **Frames and the GIF** — `openPlayback(log, { turns, fps })` plays the log on the player's virtual clock (the last
   30 turns by default, the ones before already printed); `encodeGif(log, options, layout, renderer, palette)`
   encodes it, each frame only the rectangle that changed, identical frames merged. For parallel exports:
   `frameKeys` → `planSegments` → `encodeSegment` per segment (each in its own worker) → `assembleGif`, the same
   bytes as one pass. The atlas renderer's palette is `renderer.palette.colors`; a canvas renderer's comes from
   `samplePalette`.

## Fonts

DejaVu Sans Mono (the default, and the symbols fallback), JetBrains Mono, Noto Sans Hebrew and Noto Sans Arabic are
bundled in `fonts/` (licences there). `BUNDLED_FONTS` and `FALLBACK_FONTS` give their URLs; `loadBundledFonts(name,
read)` loads a family and the fallbacks with the platform's reader. A user's own font is any TTF or OTF, one file
per style.
