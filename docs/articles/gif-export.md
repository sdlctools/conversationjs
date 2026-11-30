# From a Claude Code session to a GIF: one exporter for the browser and the command line

> **Status: draft, to be published after review.** This article describes conversationjs's GIF export (CVJ-37), now
> built as `@conversationjs/export`, and the four trials that shaped it. The numbers are from the trials, run on
> 2026-11-29 and 2026-11-30.

![The sample session exported as a GIF by the glyph-atlas renderer](../images/gif-export/sample-session.gif)

_The repository's sample session (two prompts, 39 seconds), exported by the trial's glyph-atlas renderer: 274 frames,
0.6 MB._

## Why a GIF

[conversationjs](../../README.md) replays Claude Code session logs as a terminal in the browser, and streams live
sessions as they happen. A live player is the best way to watch a session, but it can't go everywhere: a README, a
pull request, an issue, a chat message, a slide. Those places take an image, and the image that moves everywhere is
still the animated GIF.

So we want an export: a session log goes in, and a GIF of it playing, exactly as our `Terminal` component shows it,
comes out.

We were not the first to want this. [agent-log-gif](https://github.com/ysamlan/agent-log-gif) does it in Python with
Pillow; its web version runs that same Python in the browser through Pyodide, and shrinks the result with
gifsicle-wasm in a worker. It inspired this work. Our constraints were different:

- **TypeScript only.** No Python runtime to download into a page, no native code.
- **One implementation, two versions.** A site that offers exports online runs it in the visitor's browser, so a log
  never leaves their machine. Someone who'd rather work locally runs `conversationjs-export` on their own PC. Both
  must make the same GIF.
- **Reuse what conversationjs already has.** The player that drives the live `Terminal` already knows how a session
  looks at every moment. The export should draw that, not re-implement it.
- **Permissive licences only** (MIT and the like), so the packages stay MIT.

## The architecture

```mermaid
flowchart LR
    LOG[("session log<br/>(JSONL)")] -. "optional: mask secrets first" .-> RED["@conversationjs/redact"]
    RED -.-> EXP
    LOG --> EXP

    subgraph EXP["@conversationjs/export · platform-neutral"]
        direction LR
        F["frames<br/>(the player's virtual clock)"] --> LAY["layout<br/>(a grid of cells)"] --> REN["renderer<br/>(pixels)"] --> ENC["encoder<br/>(changed rectangles,<br/>one palette)"]
    end

    CORE["@conversationjs/core<br/>parser · player · themes"] --> EXP

    EXP --> WEB["in the browser<br/>exportGif() in Web Workers<br/>useGifExport() for React<br/>an 'Export GIF' page"]
    EXP --> CLI["on the command line<br/>conversationjs-export<br/>(Node, parallel processes)"]
    WEB --> GIF[/"session.gif"/]
    CLI --> GIF
```

The export is a new package, `@conversationjs/export`. It depends only on `@conversationjs/core`. Nothing in it knows
whether it runs in a browser or in Node: the same code makes the frames, lays them out, draws them and encodes the GIF.
Only the edges differ:

|             | In the browser                                                                                            | On the command line                                  |
| ----------- | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Entry point | `exportGif(log, options) → Blob`                                                                          | `conversationjs-export session.jsonl -o session.gif` |
| Runs in     | Web Workers, so the page stays responsive                                                                 | Node processes, one per core for a long session      |
| Progress    | a callback, and an `AbortSignal` to cancel                                                                | on stderr                                            |
| For         | sites that offer exports online; the example app's "Export GIF" page; React apps through `useGifExport()` | people who export on their own PC                    |
| Redaction   | "Mask secrets first", running `@conversationjs/redact` in the page                                        | piping through `conversationjs-redact`               |

Redaction stays outside the exporter, as in the rest of conversationjs: it is a step you run before sharing a log.
That matters for a GIF more than for anything else, since a GIF is made to be shared (more on this below).

### The pipeline

Exporting is five steps. The first, third and fifth were settled by the first trial; the fourth, the renderer, by the
second.

```mermaid
flowchart LR
    A["1 · frames<br/>advance the player's clock<br/>10 times a second"] --> B["2 · merge<br/>identical frames<br/>(frame.key)"] --> C["3 · layout<br/>lines → rows of cells<br/>wrapping, gutters, bands"] --> D["4 · render<br/>cells → pixels"] --> E["5 · encode<br/>only the rectangle<br/>that changed"]
```

**1. Frames from a virtual clock.** conversationjs's player turns a session into a timeline: the prompt typed
character by character, a spinner while the agent works, its words streamed in, each tool call blinking until its
result arrives. In the browser that timeline runs on the real clock. But the player's clock is virtual: it moves only
when it is told to (`advance(ms)`). So the exporter moves it 100 ms at a time and asks for a `Frame` each time: what
the terminal shows at that moment, as data, with no DOM. Walking a whole 22-minute session this way takes 0.15 s.

**2. Merging identical frames.** Every frame carries a `key` that changes exactly when what is on screen changes. A
long tool call, or a pause between turns, gives many identical samples in a row; they become one GIF frame with a
longer delay. On the sample session, 389 samples became 274 frames.

**3. Layout on a grid.** A terminal is a grid of cells, so a frame becomes rows of cells: the transcript,
bottom-aligned, with Claude Code's gutters (`❯`, `●`, `⎿`), the prompt's band, the green and red bands of a diff, the
status line ("✻ Churned for 25s"), the token counter, and the prompt box. Long lines wrap at spaces, the way the DOM
wraps them. The cell is the font's advance rounded up to whole pixels, as terminals do (9 px for a 14 px font).

**4. Rendering**, cells to pixels: the subject of the second trial.

**5. Encoding**: the subject of the first.

## Trial 1: can it be done, and how big are the GIFs?

The first trial was a throwaway spike, written to find what could fail before designing anything. It drew frames with
a canvas (`@napi-rs/canvas` in Node, which has the same 2D API as a browser's `OffscreenCanvas`) and encoded them
with [gifenc](https://github.com/mattdesl/gifenc), a small MIT-licensed GIF encoder in plain JavaScript.

### Encode only what changed

A GIF frame doesn't have to cover the whole image. It can be a smaller rectangle placed at an offset, drawn over what
the previous frames left. In a terminal, most frames change very little: a few characters of streamed text, the
spinner's glyph, a counter. So for every frame the encoder compares the pixels with the previous frame's, finds the
bounding box of what changed, and encodes only that.

![Two frames with the changed rectangle highlighted](../images/gif-export/changed-rectangles.png)

_Left: while text streams in, only the status line and the new characters change, under 1% of the frame. Right: when
a new line arrives, the whole transcript scrolls up one row and nearly everything changes._

On the sample session it made the GIF 5 to 10 times smaller, and made the frame rate nearly free:

![Chart: GIF size by frame rate, whole frames against changed rectangles](../images/gif-export/chart-encoding.svg)

| Frame rate | Distinct frames | Whole frames | Changed rectangle only |
| ---------- | --------------- | ------------ | ---------------------- |
| 5 fps      | 170             | 3.98 MB      | 0.74 MB                |
| 10 fps     | 274             | 6.37 MB      | 0.77 MB                |
| 15 fps     | 340             | 7.89 MB      | 0.77 MB                |

On average only 8% of a frame's pixels changed. More frames per second add more frames, but each new one changes
less, so the size barely moves. We settled on 10 fps.

Three things in the encoder needed care:

- **gifenc always places a frame at (0, 0).** Its image descriptor has no offset. The spike patched the four offset
  bytes after encoding each frame; the package will write the GIF's frame headers itself and use gifenc only for what
  it does best, the LZW compression of the pixels.
- **A palette has to be chosen once.** A GIF frame has at most 256 colours. Per-frame palettes would let colours shift
  between frames, so one palette is used for the whole GIF.
- **gifenc's colour lookup isn't deterministic.** It caches the nearest palette entry per 16-bit colour bucket, so two
  slightly different colours share whichever entry was found first, and that depends on the frame. The difference is
  invisible (at most 11/255 a channel), but it means the same frame can encode to different bytes. The second trial
  removes it.

The rest was fast: drawing a frame took about 2 ms, and encoding the whole sample's changed rectangles 0.3 s.

### What a real session costs

Then the same spike ran on a real working session: 31 prompts, 3,602 transcript lines, 22 minutes of playback. Before
anything else, `conversationjs-redact` masked the one credential it found.

| Export            | Window  | GIF frames | GIF     | Time   |
| ----------------- | ------- | ---------- | ------- | ------ |
| The last turn     | 871×608 | 131        | 1.0 MB  | 0.8 s  |
| The last 3 turns  | 871×608 | 916        | 6.3 MB  | 3.1 s  |
| The last 3 turns  | 678×381 | 916        | 3.6 MB  | 2.0 s  |
| The whole session | 871×608 | 11,736     | 72.8 MB | 18.3 s |
| The whole session | 678×381 | 11,736     | 41.2 MB | 10.5 s |

_Times from a clean rerun with nothing else running (the first run's were slower: other work shared the CPU); sizes
and frame counts were identical in both runs._

The lesson: **a GIF's size follows the lines printed, not the time played.** Every new line scrolls the transcript,
and a scroll changes the whole transcript area (the right-hand image above), so each printed line costs about 20 KB.
A few turns make a GIF you can post; a whole working session does not. Hence the export's turn ranges: by default the
last 30 turns, or any number, or `all`. For whole sessions, video (MP4 or WebM through the browser's WebCodecs) is
the better format, and a later step.

Three more findings came out of real data:

- **A long export can run in parallel.** The frame keys for the whole session take 0.15 s to compute, so the timeline
  can be cut into segments, each starting where the frame changes, and each segment encoded by its own worker. Joined,
  the segments gave a GIF **byte-identical** to the one-process GIF, in about half the time with four workers (2.0 s against 3.7 s for the last three turns).

    ```mermaid
    flowchart LR
        K["walk the clock once<br/>(frame keys only, 0.15 s)"] --> S["cut into segments<br/>at frame changes"]
        S --> W1["worker 1"] & W2["worker 2"] & W3["worker 3"] & W4["worker 4"]
        W1 & W2 & W3 & W4 --> J["join the parts<br/>(the same bytes as one worker)"]
    ```

- **The canvas package leaked.** `@napi-rs/canvas` 1.2.1 keeps about 2 MB of native memory every time pixels are read
  back (`getImageData`, `canvas.data()`), and garbage collection never frees it: 750 reads took a process from 140 MB
  to 1.7–2.0 GB (two runs). The whole session only fit by running segments in separate processes. Browsers don't have this problem, but
  the command-line version would.
- **Home directories are in nearly every frame.** Bash tool calls show their full command, and commands are full of
  `cd /home/<user>/…`. Masking secrets doesn't hide that, so the redactor's optional `--home` layer matters most for
  a GIF.

## The design question the trials raised

With two versions, drawing text through a canvas has two costs:

- **Different pixels on every platform.** Chrome, Firefox, Safari and a Node canvas each anti-alias text their own
  way, so the same log would make slightly different GIFs in different places.
- **A native package in Node.** And the one tried leaks.

There is another way to draw a terminal. A terminal is a grid of cells, and the same few hundred characters appear
again and again. So each character can be rasterized **once** into a small coverage mask (how much of each pixel the
glyph covers), and every frame assembled from those masks by plain code. That is a **glyph atlas**, and it is how GPU
terminals draw. The second trial built one and raced it against the canvas.

## Trial 2: canvas against glyph atlas

### Two renderers, one layout

To make the comparison fair, both renderers share the layout step. It turns a frame into a list of drawing operations
(fill this rectangle, draw this text in this colour on this background at this cell), and a renderer only turns
operations into pixels.

```mermaid
flowchart TB
    OPS["drawing operations<br/>(shared layout)"] --> CV & AT
    subgraph CV["canvas renderer"]
        direction TB
        C1["the platform's canvas draws each character<br/>(fillText, with the system's text engine)"] --> C2["read the pixels back (RGBA)"] --> C3["find each pixel's nearest palette colour"]
    end
    subgraph AT["glyph-atlas renderer"]
        direction TB
        A1["each glyph rasterized once,<br/>in plain JavaScript, from the font file"] --> A2["copy masks into the frame,<br/>as palette indices directly"]
    end
    CV --> IDX["palette indices → diff → encode"]
    AT --> IDX
```

### How the atlas renderer works

**Glyphs from the font file.** The font is parsed with [opentype.js](https://github.com/opentypejs/opentype.js)
(MIT), which gives each glyph's outline as lines and Bézier curves. Curves are flattened to short lines, and a
coverage rasterizer of about a hundred lines (the signed-area accumulation technique from
[font-rs](https://github.com/raphlinus/font-rs)) computes, for every pixel, how much of it lies inside the outline.
That fraction is the anti-aliasing.

![The glyph g: its outline over the pixels it covers, magnified](../images/gif-export/rasterizer-glyph.png)

_The letter g at 14 px in a 9 × 22 px cell: the outline (orange) and the coverage of each pixel (darker is more
covered). The dashed line is the baseline._

**Shapes for box-drawing characters.** Some of Claude Code's characters are lines and blocks: `⎿` under a tool call,
`─ │ ┌ ┐` in tables and trees, `▌` for the prompt's cursor. Terminals draw these as shapes rather than taking them
from the font, so they join up cleanly between cells and look the same in any font. The atlas does the same. It
turned out to matter: DejaVu Sans Mono, the font of the trials, has no `⎿` at all. The canvas had quietly borrowed one
from a CJK font on the test machine.

**The atlas.** The masks are cached per character and style (regular, bold, italic). The sample session needed 107;
real sessions needed 80 to 110, built in 6 to 8 ms.

![The glyph atlas the sample session used](../images/gif-export/glyph-atlas.png)

_Every glyph the sample session needed, at 3× (bold in warm tones). The `L`-like glyph and the bar are `⎿` and `▌`,
drawn as shapes._

**An exact palette.** In a frame drawn this way, the only colours that can appear are the theme's colours and, at a
glyph's anti-aliased edges, a foreground blended over a background. With the coverage quantized to ten steps, every
possible colour is known in advance: 208 of them, which fits a GIF's 256. Each pixel's palette index is a table lookup,
written straight into the frame, with no colour search and no cache: the same frame always encodes to the same bytes.

![The exact palette: each foreground over each background, in ten steps](../images/gif-export/exact-palette.png)

_The 25 foreground-on-background pairs the terminal uses, each in ten coverage steps from the background to the
foreground._

### The test

Both renderers exported the same eight sessions: seven real sessions from our own projects (from the median size of
1,214 logs up to the largest, from five projects), plus the 22-minute session from the first trial. Every log was
redacted first; the redactor masked secrets in two of them. Settings: DejaVu Sans Mono at 14 px, 100 × 22 cells,
928 × 608 px, 10 fps, the last 30 turns, four worker processes.

| Session | Log     | Turns animated | GIF frames | Canvas GIF | Canvas time | Atlas GIF  | Atlas time |
| ------- | ------- | -------------- | ---------- | ---------- | ----------- | ---------- | ---------- |
| A       | 0.8 MB  | all (1)        | 1,314      | 7.4 MB     | 3.4 s       | 6.3 MB     | 1.9 s      |
| B       | 1.6 MB  | all (1)        | 826        | 4.7 MB     | 2.8 s       | 4.0 MB     | 1.1 s      |
| C       | 1.9 MB  | all (5)        | 3,520      | 20.6 MB    | 7.1 s       | 17.4 MB    | 2.6 s      |
| D       | 3.4 MB  | all (18)       | 8,769      | 54.8 MB    | 13.5 s      | 45.8 MB    | 5.0 s      |
| E       | 3.6 MB  | all (23)       | 3,808      | 29.0 MB    | 7.8 s       | 24.3 MB    | 2.8 s      |
| F       | 10.3 MB | last 30 of 77  | 5,610      | 39.5 MB    | 10.7 s      | 33.2 MB    | 3.8 s      |
| G       | 43 MB   | all (7)        | 6,398      | 31.7 MB    | 12.2 s      | 26.8 MB    | 5.0 s      |
| H       | 16.7 MB | all (31)       | 11,736     | 65.4 MB    | 18.0 s      | 55.1 MB    | 7.0 s      |
| **All** |         |                | **41,981** | **253 MB** | **75.5 s**  | **213 MB** | **29.2 s** |

_Times from a clean rerun with nothing else running; the first run's were inflated by other work sharing the CPU.
Sizes and frame counts were identical in both runs, and every atlas GIF was byte-identical._

![Chart: export time per session, canvas against atlas](../images/gif-export/chart-renderer-time.svg)

![Chart: GIF size per session, canvas against atlas](../images/gif-export/chart-renderer-size.svg)

### Results

- **Speed: the atlas was 2.6× faster** end to end, and 5× faster at drawing alone (27 s of CPU against 136 s).
  Copying a few hundred small masks costs less than asking a text engine to shape and anti-alias every character, then
  reading the pixels back and searching the palette for each one.
- **Size: the atlas's GIFs were 16% smaller**, from the same frames. Exact colours compress better than colours
  matched to a palette sampled from a few frames: an area of one colour stays exactly one index.
- **Memory: a fifth or less.** At most 376 MB per process, against about 2 GB for the canvas (most of it the leak
  above).
- **Looks: the same at normal size.** Layout, wrapping and colours are identical, since they are shared. Up close, the
  atlas's text is a little lighter and softer: the platform's text engine applies hinting (snapping stems to whole
  pixels) and the trial's rasterizer does not.

![The same frame drawn by the canvas (left) and the atlas (right)](../images/gif-export/canvas-vs-atlas.png)

![A detail at 3×: canvas above, atlas below](../images/gif-export/canvas-vs-atlas-zoom.png)

### What neither renderer handles yet

The real sessions held more than English. One translated an app into Hebrew; others printed emoji (`✅ ⏳ 💀 ℹ️`),
and vitest's separator lines (`⎯⎯⎯`). A synthetic line of each shows what happens:

![Hebrew, emoji, CJK and Cyrillic, drawn by the canvas (top) and the atlas (bottom)](../images/gif-export/unicode-test.png)

- **Hebrew:** the canvas draws it **backwards**. Drawing one character per cell loses right-to-left order, which a
  browser's DOM handles by itself with the Unicode bidirectional algorithm. The atlas has no Hebrew glyphs in this font
  and draws boxes.
- **Chinese and Japanese:** the canvas squeezes each character into one cell; they take two. The atlas draws boxes.
- **Emoji:** the canvas draws them in colour; the atlas draws boxes.
- **`⎯`:** not in the font either. The canvas borrowed it; the atlas drew boxes (it will be drawn as a shape, like
  `⎿`).

So two things belong in the **shared layout**, whichever renderer is kept: the Unicode bidirectional algorithm, per
line, and East Asian widths, so wide characters take two cells. And the atlas needs a chain of places to find a glyph:

```mermaid
flowchart LR
    CH["a character"] --> SH{"a line or<br/>block shape?"}
    SH -- yes --> DRAW["drawn as a shape"]
    SH -- no --> FONT{"in the chosen font?"}
    FONT -- yes --> R1["rasterized from it"]
    FONT -- no --> FB{"in a bundled<br/>fallback font?<br/>(Hebrew, Arabic, CJK)"}
    FB -- yes --> R2["rasterized from it"]
    FB -- no --> PC{"a platform canvas<br/>available?"}
    PC -- yes --> R3["drawn once by it<br/>(colour emoji too)"]
    PC -- no --> BOX["a box"]
```

The platform's canvas comes back at the end of the chain, but only for the rare character, once per character, never
once per frame. In the browser that is an `OffscreenCanvas`; on the command line, an optional canvas package. Colour
emoji then need a few palette entries of their own.

### Two smaller findings

- **Turn ranges need counting.** The player can print the turns before a range at once and animate the rest
  (`history: N`). But with N turns or fewer, it shows everything at once, which is right for a live viewer and wrong
  for an export, so the exporter counts turns first. And a turn can start with a slash command as well as a prompt
  (one session began with a command and had no other), so both count.
- **Multi-line prompts.** A prompt's newlines reach the input box; the canvas and the atlas both need to show its last
  lines, as the DOM's box does.

## Trial 3: Unicode, fonts, Node canvases and a real browser

The first two trials ran in Node, in one font, on mostly English text. The third closed those gaps, with the code
arranged as the package will be: an export core with no platform code in it (turns, frame keys, segments, encoding), a
shared layout, and two renderers that take fonts as bytes and a canvas as a function. **Node (in worker threads) and
Chrome (in Web Workers) ran the very same files.**

### A layout that knows Unicode

The layout now works on **grapheme clusters** (`Intl.Segmenter`), not code points: `ℹ️`, `👍🏽`, `👨‍👩‍👧` or an
accented letter is one unit. Each takes **0, 1 or 2 cells** (East Asian widths, and two for emoji presentation), and
wrapping counts cells. Then the **Unicode bidirectional algorithm** ([bidi-js](https://github.com/lojjic/bidi-js),
MIT) resolves each logical line with a left-to-right base, as the DOM `Terminal` does, and each wrapped row is put in
display order, with brackets mirrored inside right-to-left runs.

The test lines from trial 2, as Chrome's DOM draws them (the reference, top) and as the two renderers draw them in a
Web Worker:

![The Unicode test lines: the DOM reference, the atlas and the canvas, in Chrome](../images/gif-export/unicode-chrome-dom-vs-renderers.jpg)

Hebrew now reads in the right order in both renderers, brackets mirrored as in the DOM; Chinese, Japanese and Korean
take two cells; emoji come in colour; Claude Code's symbols, Greek, Cyrillic and accents are right. The atlas finds
each glyph along a chain: a drawn shape, the chosen font, a **symbols font**, **bundled script fonts** (Noto Sans Hebrew,
26 KB; Noto Sans Arabic, 238 KB), and, for what no bundled font has (CJK, colour emoji), **the platform's canvas**,
once per character.

One gap remains: **Arabic letters aren't joined.** Arabic letters change shape with their neighbours, and drawing one
per cell loses that; the DOM joins them. Shaping each Arabic run as a whole is the next thing to try.

### Fonts: yours or ours

The atlas parses font files itself, so a font is just bytes: one of ours, or the user's. Five monospace fonts drew
the same moment of the sample session:

![The same frame in DejaVu Sans Mono, JetBrains Mono, Liberation Mono, Noto Sans Mono and Ubuntu Mono](../images/gif-export/font-sheet.png)

Every one lacks some of the characters Claude Code prints. JetBrains Mono lacks the spinner's glyphs (`✻ ✢ ✳ ∗ ✽`);
others lack `❯` or `✓`. So a symbols font (DejaVu Sans Mono) always sits behind the chosen one, and fills in 2 to 5
glyphs per font. Two limits: a variable font gives only its default weight (Ubuntu Mono's bold came out regular), so
a user's font needs a file per style; and font collections (`.ttc`, the usual form of CJK fonts) and colour-emoji
fonts can't be read this way, which is why those come from the platform.

### A canvas package for Node

For the command line's `canvas` renderer, and for the atlas's last fallback, Node needs a canvas. Three packages drew
and read back 750 frames each:

| Package                      | Memory after 0 / 250 / 500 / 750 frames | Draw + read a frame | Colour emoji |
| ---------------------------- | --------------------------------------- | ------------------- | ------------ |
| `@napi-rs/canvas` 1.2.1      | 151 / 789 / 1,415 / 2,039 MB (leaks)    | 3.0 ms              | yes          |
| `skia-canvas` 4.0.1          | 267 / 277 / 339 / 317 MB                | 12.4 ms             | yes          |
| `canvas` (node-canvas) 3.2.3 | 71 / 145 / 145 / 145 MB                 | 12.5 ms             | no           |

The fastest leaks; of the two that don't, skia-canvas also draws colour emoji. It becomes an optional dependency of
the command line: the atlas, the default, doesn't need it.

### In a real browser

All eight sessions again, the last 30 turns, four workers each, in Chrome 158 and in Node:

|                          | Glyph atlas       | Canvas                           |
| ------------------------ | ----------------- | -------------------------------- |
| Chrome 158 (Web Workers) | 30.9 s · 212.4 MB | 84.9 s · 250.3 MB                |
| Node (worker threads)    | 32.8 s · 212.4 MB | 263.9 s · 284.7 MB (skia-canvas) |

- **The browser is as fast as Node** for the atlas, and its own canvas is three times faster than skia-canvas.
- **The same bytes in Chrome and Node.** The atlas's GIF of the sample session has the same SHA-256 in both
  (`b75adf3c…`). Of the eight sessions, the five without emoji came out byte-identical, Hebrew included, and all eight
  the same size; the three with emoji differ only in the emoji, which each platform draws its own way.
- **The atlas leads in the browser too:** 2.7× faster than Chrome's canvas and 15% smaller.

Two bugs turned up on the way, both in the platform fallback. A grey emoji (`💀`, and the family `👨‍👩‍👧`, which this
machine's emoji font draws in grey) was mistaken for text and painted as a tinted shape; it is now treated as a
picture whenever its pixels aren't the white it was asked to draw. And a font list ending in `sans-serif` sent the
family emoji to a font that drew a box; the fallback now names one font and lets the platform choose.

## Trial 4: Arabic

Arabic is cursive: a letter takes one of up to four shapes depending on whether it joins the letters beside it, `ل`
and `ا` must become the ligature `لا`, and vowel marks sit on the letters. A terminal grid that draws one letter per
cell loses all of that. The fourth trial compared three ways to get it back, against Chrome's DOM:

- **joined forms, one per cell**, from our own implementation of the Unicode joining rules (the forms come from
  Unicode's presentation-form blocks, so no data table is shipped);
- **whole words shaped by HarfBuzz**, the shaping engine of Chrome and Firefox, in its WebAssembly build;
- **whole words shaped by the platform's canvas.**

![Arabic test lines: the DOM, joined forms per cell, and HarfBuzz word shaping, in Chrome](../images/gif-export/arabic-dom-vs-renderers.png)

HarfBuzz, shaping each word with the monospace font first and Noto Sans Arabic for letters it lacks, came closest to
the DOM, covered Persian, Urdu, Kurdish, Pashto and Sindhi, and gave the same pixels in Node and Chrome. It costs 434
KB of WebAssembly, loaded only when a log contains Arabic, and nothing measurable in time. Everything learned (the
rules, the pipeline, a checklist and a test corpus) is in a guide of its own:
[Arabic in the GIF export](../guides/arabic.md).

![An Arabic session exported: a prompt typed, an answer streaming in, the end](../images/gif-export/arabic-session-stills.png)

## Where the design stands

Decided:

1. **Two versions from one implementation:** the browser and `conversationjs-export`.
2. **The themes become data in `@conversationjs/core`,** shared by the DOM `Terminal` and both exports. The CSS keeps
   its custom properties, and a test checks they match the data.
3. **Fonts are selectable:** the ones we bundle (JetBrains Mono, DejaVu Sans Mono) or your own font file, with a
   symbols font, Hebrew and Arabic fonts, and the platform behind it.
4. **By default, the last 30 turns,** or any number, or `all`.
5. **The working verbs stay varied.** Each turn shows one of Claude Code's "-ing" verbs ("Clauding…", "Noodling…"),
   picked from the turn's id so a replay always shows the same one, and the list can be replaced.

6. **Both renderers, the user's choice; the glyph atlas by default.** One option, `renderer: 'atlas' | 'canvas'`. The
   atlas is faster, smaller and the same everywhere, with no native package. The canvas uses the platform's own text
   engine and the system's fonts; on the command line it needs an optional canvas package (skia-canvas). Both share
   the layout, with bidirectional text and wide characters.

7. **Arabic is drawn properly:** words shaped by HarfBuzz in the atlas, by the platform in the canvas renderer.
8. **The direction is an option:** `dir: 'ltr' | 'rtl' | 'auto'`, on the page's `Terminal` and the export alike.
   `'rtl'` mirrors the whole terminal, as an RTL page; `'auto'` decides line by line, so Arabic lines start at the
   right and English lines at the left in the same session.

The work is split into six parts: the themes as data (CVJ-39), the renderer (CVJ-40), the encoder (CVJ-41), the
command line (CVJ-42), the browser part (CVJ-43), and the example app's "Export GIF" page (CVJ-44). The first three
are shared; the last three can follow in any order.

## Appendix: how the trials were run

- **Machine:** Linux, Node 24, 20 cores; four worker processes.
- **Fonts:** DejaVu Sans Mono (regular, bold, oblique) at 14 px.
- **Frames:** 10 per second of playback, merged by `frame.key`; the player's default timings.
- **Trial 1:** `@napi-rs/canvas` 1.2.1 and gifenc 1.0.3; palette quantized from 24 frames spread over the playback.
- **Trial 2:** the same, plus opentype.js 2.0.0 for the atlas; the layout shared by both renderers; 9-pixel cells.
- **Trial 4:** harfbuzzjs 1.6.4; DejaVu Sans Mono and Noto Sans Arabic; a synthetic Arabic session from the core's
  `scriptToJsonl`.
- **Trial 3:** bidi-js 1.1.0 and get-east-asian-width 1.7.0 in the layout; skia-canvas 4.0.1 and node-canvas 3.2.3
  surveyed; JetBrains Mono 2.304, Noto Sans Hebrew and Arabic; Chrome 158 driven through the Claude in Chrome
  extension; Node in worker threads.
- **Verification:** GIFs decoded with ImageMagick and compared frame by frame; segmented exports compared byte for byte
  with one-process exports.
- **Privacy:** every real log was redacted before rendering. The images in this article come only from the
  repository's sample session and from made-up text.
