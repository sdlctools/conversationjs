# Export: a conversation as a GIF, in the browser and on the command line (CVJ-37)

Status: **built** (2026-11-30): CVJ-39 to CVJ-45 are merged into `feature/CVJ-37-gif-export`, waiting for the user's
review. Open: the verb list (below). What building changed or found is under "Built", after the trials.

## Decisions (the user)

1. **Two versions, browser and command line** (2026-11-29): "we will develop a browser version as well as server-side
   version. Like people who want to make this online, then they can make it online. If they prefer to do it in their
   local PC, … there's a server-side utility, just like the … site we referenced, but our implementation."
2. **The glyph atlas gets its own trial** (2026-11-29), run on the same conversations as the canvas trial; the user
   compares the two and picks which to keep.
3. **The themes become data in `core`**, shared by the DOM `Terminal` and both export versions: "that's smart
   solution".
4. **Fonts are selectable:** the fonts we provide, or the user's own font file.
5. **An export takes the last 30 turns by default**, with any number of turns or `all` as options.
6. **Six sub-issues** (below), each on its own `feature/CVJ-n-…` branch merged into `feature/CVJ-37-gif-export`,
   which goes to `development` as one PR.
7. **Both renderers, the user's choice** (2026-11-30): "add two options to the user choice with which to generate the
   GIF, … with canvas, either with Atlas". The glyph atlas is the default; the canvas is an option (see "Drawing").
8. **Arabic is supported properly** (2026-11-30): "If we can to care about Arabic, I'd like to." Arabic words are
   shaped by HarfBuzz (trial 4); how to handle Arabic is documented in [`docs/guides/arabic.md`](../guides/arabic.md).
9. **The terminal's direction is an option** (2026-11-30): "we can provide it as an optional kind of dir equals ltr
   is rtl, and then we will render as user asks." `dir: 'ltr' | 'rtl' | 'auto'`, default `'ltr'`, the same option on the DOM `Terminal` and on the export, so a GIF
   always shows what the page shows (see "Options"). `'auto'` added the same day: "Sure, auto will work too."

## What it is

A session log goes in, and an animated GIF of it playing, as the `Terminal` shows it, comes out. The GIF is something
to put in a README, an issue or a chat, where a live player can't go. It comes in two versions with one
implementation:

- **In the browser,** for a site that offers export online: no server, no upload, no Python. The log never leaves the
  visitor's machine.
- **On the command line** (`conversationjs-export`), for people who'd rather do it on their own PC, as
  agent-log-gif's command does, but ours.

The reference is agent-log-gif (github.com/ysamlan/agent-log-gif): Python and Pillow, whose web version runs that
Python in Pyodide and shrinks the output with gifsicle-wasm (GPL) in a separate worker. Ours is TypeScript only, and
reuses the player we already have.

## The trial (2026-11-29)

A spike in `/tmp/cvj37` (session-only, not committed) checked the parts that could fail before writing any design:

1. **Frames with no DOM.** A `Player` fed the whole log, then `advance(100)` at a time: 10 frames per second of
   playback. Consecutive frames with the same `frame.key` are merged into one longer GIF frame.
2. **A canvas renderer.** About 200 lines that draw a `Frame` with the 2D context API only: the transcript,
   bottom-aligned; the gutters, diff bands and prompt band; the status line; the token counter; the prompt box. Run
   on `@napi-rs/canvas` in Node, but it only uses calls that an `OffscreenCanvas` in a Worker has too.
3. **Encoding with gifenc** (MIT): one palette for the whole GIF, then each frame encoded two ways:
   the whole frame, or only the rectangle that changed since the previous frame.

Results on `fixtures/sample-session.jsonl` (2 prompts, 61 transcript lines, 38.8 s of playback), 871×608 px, 14 px
DejaVu Sans Mono, 22 rows:

| fps | distinct frames | whole frames | changed rectangle only | draw per frame |
| --- | --------------- | ------------ | ---------------------- | -------------- |
| 5   | 170             | 3.98 MB      | 758 KB                 | 2.4 ms         |
| 10  | 274             | 6.37 MB      | 785 KB                 | 2.1 ms         |
| 15  | 340             | 7.89 MB      | 784 KB                 | 2.0 ms         |

What it showed:

- **The pipeline works and is fast.** Frames: 6 ms in total. Drawing: about 2 ms a frame. Encoding the changed
  rectangles: 0.3 s for the whole GIF. A 10-minute session is seconds of work, not minutes.
- **Encoding only the changed rectangle is the big win: 8× smaller**, and it's what makes the frame rate nearly free.
  On average only 8% of a frame's pixels changed. Decoded with ImageMagick, the two encodings give the same 274 frames, apart from the colour-cache difference below.
- **gifenc can't place a frame at an offset**: its image descriptor always says (0, 0). The spike patched the four
  bytes after encoding. The package would write the GIF's frame headers itself (a few dozen lines) and use gifenc only
  for the LZW-compressed pixels, or vendor gifenc's encoder (MIT) with that one change.
- **gifenc's colour cache isn't deterministic** across calls: the same colour can map to neighbouring palette entries
  depending on what it met first (up to 11/255 a channel, not visible). A palette built from the theme, with an exact
  colour → index table, removes it and skips the nearest-colour search.
- **Size follows the lines printed, not the time.** About 13 KB per transcript line: every new line scrolls the
  transcript, and a scroll changes the whole transcript area. The frame rate and speed barely matter (733–785 KB at
  any setting). So a session that prints 1,000 lines makes a GIF of about 13 MB. **The ways to make it smaller are
  printing fewer lines (a range of turns) and drawing fewer pixels (fewer rows, a smaller font).**
- **The canvas has to wrap lines itself.** The spike wraps at a fixed column count by characters, so words break in
  the middle ("t / he"). The renderer needs the DOM's rule (break at spaces, anywhere only when a word is too long).
- The glyphs Claude Code uses (`❯ ● ∴ ⎿ ✻ ✢ ✳ ∗ ✽ · ▌ … ↓ ✓`) all drew in DejaVu Sans Mono.

### The trial on a real session (2026-11-29)

The user's own log in `examples/private/` (gitignored), with the user's consent, after `conversationjs-redact` (one credential
masked). 16.7 MB, 31 prompts, 3,602 transcript lines, 22.2 min of playback. The GIFs and stills are in `examples/private/gif-export-trial/` (gitignored, with the scripts that made them).

| what             | size    | distinct frames | GIF     | time (4 processes) |
| ---------------- | ------- | --------------- | ------- | ------------------ |
| the last turn    | 871×608 | 131             | 1.0 MB  | 0.8 s (one)        |
| the last 3 turns | 871×608 | 916             | 6.3 MB  | 3.1 s              |
| the last 3 turns | 678×381 | 916             | 3.6 MB  | 2.0 s              |
| the whole        | 871×608 | 11,736          | 72.8 MB | 18.3 s             |
| the whole        | 678×381 | 11,736          | 41.2 MB | 10.5 s             |

What it added:

- **A whole working session is not GIF material.** 73 MB at full size, 41 MB small: about 20 KB per transcript line,
  as the sample predicted (longer tool output scrolls more). **A GIF is for a few turns**; the default has to be a
  range (the last turn or the last few), with the whole session as a choice that shows its estimated size first. For
  whole sessions, video (below) is the format that fits.
- **Turn ranges already work** through the player's `history: N`: the turns before are printed at once, as the first
  frame, and the last N are animated.
- **The export splits into segments that run in parallel**, cut where the frame changes: the joined GIF was
  byte-identical to the one-process GIF (last 3 turns). In the browser this means several Workers for long exports.
  The player's frame keys for the whole session take 0.15 s, so the segments and a size estimate are cheap.
- **Real text shows the wrapping defect everywhere** ("devel / opment"), and a wrapped row can start with a space.
  Everything else (glyphs, diff bands, the running tool's bullet, the status line, the counter) drew right.
- **Paths with the user's home directory are in nearly every frame** (`cd /home/<user>/…` in Bash headers). Secrets
  masking alone doesn't hide them: redaction's `--home` (CVJ-36) matters for a shared GIF.
- **`@napi-rs/canvas` 1.2.1 leaks the pixels it returns:** `getImageData` (and `canvas.data()`) keeps about 2 MB a call
  that GC never frees (750 calls: 140 MB → 1.7–2.0 GB, in two runs). The whole session only fit in segments run by separate
  processes. Not a browser problem (`OffscreenCanvas`), but the Node version must use another canvas or work round it.

### The renderer trial: canvas or glyph atlas (2026-11-29)

Two renderers behind one shared layout, so only the pixels differ:

- **canvas:** the platform's canvas draws each character (`@napi-rs/canvas` here; `OffscreenCanvas` in a browser).
- **atlas:** no canvas. The font file is parsed (opentype.js, MIT), each glyph is rasterized once by a 100-line
  anti-aliasing rasterizer in plain JavaScript, and frames are written straight as palette indices. Box-drawing and
  block characters (`⎿ ─ │ ┌ … ▌ █`) are drawn as shapes, as terminals do. The palette is exact: the theme's colours
  and each foreground over each background at 9 coverage steps (208 colours).

Both: DejaVu Sans Mono 14 px, 9 px cells, 100×22, 928×608 px, 10 fps, the last 30 turns, 4 processes. Seven logs from
the user's conversations folder (`…/github-web-viewer/data/conversations`, given by the user for this trial; five
projects, from the median size up to the largest), redacted first (secrets masked in two), plus the user's log from
the first trial. Results, GIFs, stills and scripts: `examples/private/gif-export-trial-2/` (gitignored).

| log | size    | turns animated | GIF frames | canvas: GIF | time   | atlas: GIF | time   |
| --- | ------- | -------------- | ---------- | ----------- | ------ | ---------- | ------ |
| A   | 0.8 MB  | all (1)        | 1,314      | 7.4 MB      | 3.4 s  | 6.3 MB     | 1.9 s  |
| B   | 1.6 MB  | all (1)        | 826        | 4.7 MB      | 2.8 s  | 4.0 MB     | 1.1 s  |
| C   | 1.9 MB  | all (5)        | 3,520      | 20.6 MB     | 7.1 s  | 17.4 MB    | 2.6 s  |
| D   | 3.4 MB  | all (18)       | 8,769      | 54.8 MB     | 13.5 s | 45.8 MB    | 5.0 s  |
| E   | 3.6 MB  | all (23)       | 3,808      | 29.0 MB     | 7.8 s  | 24.3 MB    | 2.8 s  |
| F   | 10.3 MB | last 30 of 77  | 5,610      | 39.5 MB     | 10.7 s | 33.2 MB    | 3.8 s  |
| G   | 43 MB   | all (7)        | 6,398      | 31.7 MB     | 12.2 s | 26.8 MB    | 5.0 s  |
| H   | 16.7 MB | all (31)       | 11,736     | 65.4 MB     | 18.0 s | 55.1 MB    | 7.0 s  |
| all |         |                | 41,981     | 253 MB      | 75.5 s | 213 MB     | 29.2 s |

Times from a clean rerun on 2026-11-30 (the first run's times were inflated: other renders shared the CPU); sizes
and frames were identical in both runs.

What it showed:

- **The atlas is 2.6× faster** in wall time (5× in drawing alone: 27 s against 136 s of CPU), **16% smaller**
  (exact colours compress better than quantized ones), and needs **a fifth of the memory or less** (at most 376 MB a
  process against about 2 GB, with no leak). Building the atlas costs 6–8 ms a log (80–110 glyphs).
- **They look the same at normal size.** Up close the atlas's text is a little lighter and softer: it has no hinting.
  Layout, wrapping and colours are identical (shared). Side by side: `stills/*.png`, canvas left, atlas right.
- **Neither handles non-Latin text yet** (`stills/unicode.png`):
    - **Hebrew** (log G translates to Hebrew): the canvas draws it **backwards** (character by character loses the
      right-to-left order); the atlas has no Hebrew glyphs in DejaVu Sans Mono and draws boxes.
    - **CJK**: the canvas squeezes each character into one cell; it needs two. The atlas draws boxes.
    - **Emoji** (`✅ ⏳ 💀 ℹ️`, in F, D and H): the canvas draws them in colour; the atlas draws boxes.
    - **`⎯`** (vitest's separator lines, in G and H) isn't in DejaVu Sans Mono either: the canvas borrowed it from a
      system font, the atlas drew boxes. Nor is `⎿`, Claude Code's result marker: the first trial's canvas borrowed it
      from a CJK font.

    So, whichever renderer is kept, **the shared layout needs the Unicode bidirectional algorithm per line** (a library
    such as bidi-js) and **East Asian widths** (two cells for wide characters), as the DOM does by itself. The atlas also
    needs a chain of glyph sources: shapes → the chosen font → bundled fallback fonts (Hebrew, Arabic, CJK) → the
    platform's canvas for what's left, colour emoji included (a browser's `OffscreenCanvas`; in Node an optional canvas
    package, a few calls, not one per frame) → a box. Colour emoji need a few palette entries of their own, or a frame's
    local palette.

- **Counting turns needs care:** the player's `history: N` shows everything at once when a log has N turns or fewer,
  so the export must count turns first and animate all of them then. A turn starts with a prompt or a slash command
  (`command` events); `history: N` counts only prompts, so the export counts both. And newlines in a multi-line prompt reach the
  input box; the box should show the last lines, as the DOM's does (up to 4).
- **The last 30 turns still make large GIFs:** 4–55 MB here, as the first trial predicted (about 20 KB per printed line).

### Trial 3: Node canvas packages, fonts, Unicode, the browser (2026-11-30)

What trials 1 and 2 left unmeasured, with the code reorganized as the package would be: a platform-neutral export core
(turns, frame keys, segments, encoding), a Unicode-aware shared layout, and both renderers taking fonts as bytes and a
canvas as a function, so **Node (worker threads) and Chrome (Web Workers) ran the same files**. Runbook and results:
`examples/private/gif-export-trial-3/` (gitignored).

**1. A Node canvas package that doesn't leak.** 750 frames each (about 2,000 characters drawn, then the whole frame
read back):

| Package                      | Memory after 0 / 250 / 500 / 750 frames | Leak per frame | Draw + read a frame | Colour emoji  |
| ---------------------------- | --------------------------------------- | -------------- | ------------------- | ------------- |
| `@napi-rs/canvas` 1.2.1      | 151 / 789 / 1,415 / 2,039 MB            | 2.5 MB         | 3.0 ms              | yes           |
| `skia-canvas` 4.0.1          | 267 / 277 / 339 / 317 MB                | none           | 12.4 ms             | yes           |
| `canvas` (node-canvas) 3.2.3 | 71 / 145 / 145 / 145 MB                 | none           | 12.5 ms             | no (outlines) |

`@napi-rs/canvas` 1.2.1 is the latest release, and recreating the canvas every 50 frames doesn't free the memory. So
for the command line's `canvas` renderer: **skia-canvas** (no leak, colour emoji), as an optional dependency. It is
4× slower per frame than `@napi-rs/canvas`, and its exports took 8× as long as the atlas's (below).

**2. Fonts.** opentype.js read every monospace font tried, the variable Ubuntu Mono included. What each lacks of the
characters Claude Code prints:

| Font                   | Lacks                                     |
| ---------------------- | ----------------------------------------- |
| DejaVu Sans Mono       | `⎿ ⎯` (drawn as shapes anyway)            |
| JetBrains Mono 2.304   | `⎿ ✻ ✢ ✳ ∗ ✽ ☐ ☒ ⎯`: the spinner's glyphs |
| Liberation Mono        | `❯ ∴ ⎿ ✻ ✢ ✳ ∗ ✽ ✓ ✗ ☐ ☒ ⎯`               |
| Noto Sans Mono         | `❯ ⎿ ✻ ✢ ✳ ∗ ✽ ✓ ✗ ☐ ☒ ⎯`                 |
| Ubuntu Mono (variable) | 16 of them, `❯ ●` included                |

So **a symbols font is always behind the chosen one**: DejaVu Sans Mono (335 KB). With it, JetBrains Mono and the
user's own fonts draw the sample session cleanly (2–5 glyphs from the symbols font). Limits: a **variable font gives
only its default instance** (bold came out regular), so a user's font needs a file per style; opentype.js reads
neither **font collections (`.ttc`, the usual CJK fonts) nor colour emoji** (bitmap tables), so those come from the
platform. JetBrains Mono's npm package has only WOFF2, which opentype.js can't read either: the TTFs come from its
release.

**3. Unicode.** The shared layout now splits text into grapheme clusters (`Intl.Segmenter`), gives each a width of 0,
1 or 2 cells (East Asian widths; emoji presentation), wraps by cells, and runs the **bidirectional algorithm**
(bidi-js, MIT) on each logical line with a left-to-right base (as the DOM `Terminal`, `dir="ltr"`), then reorders each
row and mirrors brackets in right-to-left runs. Against the DOM in Chrome (the reference):

| Test line                                        | Atlas (Chrome and Node)                                                                               | Canvas         | DOM          |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------- | -------------- | ------------ |
| Hebrew; Hebrew with English, digits and brackets | right order, mirrored brackets (Noto Sans Hebrew, 26 KB)                                              | right order    | the same     |
| CJK (Chinese, Japanese, Korean)                  | two cells each, from the platform                                                                     | two cells each | proportional |
| Emoji, skin tones, ZWJ sequences                 | as the platform draws them (colour; the family 👨‍👩‍👧 is a grey substitute on this machine, in all three) | the same       | the same     |
| Claude Code's symbols, `⎯`                       | right (symbols font, shapes)                                                                          | right          | the same     |
| Greek, Cyrillic, combining accents               | right                                                                                                 | right          | the same     |
| **Arabic**                                       | **letters not joined**                                                                                | **not joined** | joined       |

**Arabic is the gap**: drawing one letter per cell loses the joining (the letters' initial, medial and final forms).
A fix to try in CVJ-40: shape each Arabic run as a whole (the platform's canvas, or opentype.js's Arabic features)
and draw it over its cells. Without any canvas (Node with no canvas package), the atlas draws CJK and emoji as boxes;
everything else comes from bundled fonts.

**4. The browser.** The eight sessions of trial 2, the last 30 turns, 4 Workers, Chrome 158 against Node (worker
threads), the same files:

|                          | Atlas             | Canvas                           |
| ------------------------ | ----------------- | -------------------------------- |
| Chrome 158 (Web Workers) | 30.9 s · 212.4 MB | 84.9 s · 250.3 MB                |
| Node (worker threads)    | 32.8 s · 212.4 MB | 263.9 s · 284.7 MB (skia-canvas) |

- **Browsers are fast enough:** the atlas takes the same time in Chrome as in Node; Chrome's canvas is 3× faster than
  skia-canvas in Node.
- **The same bytes:** the atlas's GIFs from Chrome and Node were byte-identical for the 5 sessions with no emoji
  (Hebrew included, from the bundled font), and the same size for all 8. The three with emoji differ only where the
  platform draws them. The sample session: SHA-256 `b75adf3c05fa8283…` in both.
- **The atlas leads in the browser too:** 2.7× faster than Chrome's own canvas, 15% smaller.

**Found and fixed on the way:**

- A grey emoji (💀, the family 👨‍👩‍👧) was taken for text and drawn as a tinted mask (a white box, for the family):
  an emoji drawn by the platform is now a picture whenever its pixels aren't the white it was asked to draw.
- A font stack ending in `sans-serif` sent the family emoji to a font that drew a box; the platform fallback now
  names the font alone and lets the platform pick.
- A turn starts with a prompt or a slash command: the export counts both (session H has 31 turns, not 30).

### Trial 4: Arabic (2026-11-30)

Trial 3 left Arabic unjoined: one isolated letter per cell. Trial 4 tried three ways to draw Arabic (and Persian,
Urdu, Kurdish, Pashto, Sindhi) properly in the grid, against Chrome's DOM, on test lines covering joining, the lam-alef
ligature, vowel marks, tatweel, three digit sets, the zero-width non-joiner, Arabic punctuation and Arabic inside code.
The full account, and how to handle Arabic, is the guide: [`docs/guides/arabic.md`](../guides/arabic.md). Runbook and
results: `examples/private/gif-export-trial-4/` (gitignored).

| Strategy                                                                       | Result                                                                                                                   |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
| A: joined forms per cell (our own joining rules, Unicode presentation forms)   | joined, close to the DOM; needs a shaper for marks; 118 letters (Kurdish, Pashto, Sindhi) have no presentation forms     |
| B: whole words, HarfBuzz, Noto Sans Arabic                                     | perfect shapes, wide gaps between words in the monospace grid                                                            |
| **B′: whole words, HarfBuzz, the monospace font first, then Noto Sans Arabic** | **closest to the DOM**; every language tried, no missing glyph; same pixels in Node and Chrome (hash `47d2d15f` in both) |
| C: whole words, the platform's canvas                                          | as good as B′, depends on the platform (the `canvas` renderer does this)                                                 |

- **Chosen: B′ for the atlas, C for the canvas renderer.** HarfBuzz (harfbuzzjs, MIT, 434 KB of WebAssembly) loads in
  10 ms and shapes about 130 words a millisecond; it is loaded only for logs with Arabic-script text. Noto Sans
  Arabic (238 KB) is bundled as the Arabic fallback.
- **The layout's part:** zero-width joiners kept until words are formed (a Persian ZWNJ stops a join); Arabic words
  (letters, marks, tatweel, Arabic punctuation; never digits) formed before wrapping; the prompt box laid out like the
  transcript, so an Arabic prompt is typed right to left and joined.
- **An animated Arabic session** (synthetic, 138 frames) exported the same in time and size with or without shaping:
  shaping costs nothing measurable.
- **Found:** a static `import` of harfbuzzjs in a Vite-served Worker never finishes (its top-level `await`); a
  dynamic `import()` works.
- **Known limits** (in the guide): gaps between words; with `dir: 'ltr'`, lines that start with Arabic grow
  leftwards while streaming (hence decision 9's `dir: 'rtl'`);
  the cursor of an Arabic prompt sits at the wrong end; bold Arabic is drawn regular; no Nastaliq for Urdu.

### Rerunning the trials

Each trial has a runbook next to its scripts and results: `examples/private/gif-export-trial/README.md`,
`examples/private/gif-export-trial-2/README.md`, `examples/private/gif-export-trial-3/README.md` and
`examples/private/gif-export-trial-4/README.md`. **They are gitignored** (`examples/private/` holds the user's own
logs), so they exist only on the machine the trials ran on. They list what's needed (the core and redact packages
built, the scripts' pinned packages, DejaVu Sans Mono or `CVJ_FONT_DIR`, ImageMagick), where each log comes from and
how it is redacted, and one script per step (`run.sh` for trial 1; `prepare-logs.sh`, `run-all.sh`, `verify.sh` for
trial 2), with the expected results.

Checked 2026-11-30 by following both runbooks from scratch. Every size, frame count and finding reproduced: the
atlas's GIFs came out byte-identical to the first run, the canvas's with the same frames and sizes, and segmented
exports byte-identical to one-process exports for both renderers. **The times did not:** the first runs shared the CPU
with other renders, which slowed them (most of all the canvas). The times in this document are from the clean reruns;
the atlas's lead fell from the 4.6× first reported to 2.6×.

## Built (2026-11-30)

The design below was built as `@conversationjs/export` (and `useGifExport`, the Terminal's `dir` prop, the example
app's Export GIF page), sub-task by sub-task: CVJ-39 (themes), CVJ-40 (layout and renderers), CVJ-45 (the Terminal's
`dir`), CVJ-41 (frames and encoder), CVJ-42 (the command), CVJ-43 (the browser), CVJ-44 (the page). 200 tests pass.

What building found, beyond the trials:

- **A Persian ZWNJ rides in the cluster before it.** `Intl.Segmenter` attaches the zero-width non-joiner to the
  preceding grapheme, so the joined-forms strategy now looks for a joiner inside a cluster (the trial had split text
  by code point and missed it). The guide says so.
- **Parity with the DOM, checked side by side in Chrome for each `dir`,** found three things in the export's layout:
  a diff's line number must end next to its sign in either direction (the DOM aligns it to its column's end); the
  window's own text (the token counter) goes through bidi (`tokens 29172` under `rtl`); a right-to-left line's gutter
  marks are mirrored (`❯` → `❮`), as the browser draws them.
- **The GIF file is written here** (header, palette, loop, frames at their offset); gifenc only compresses the pixels.
  Its ES build and its CommonJS build export differently; a small shim takes both. Each pixel of an RGBA frame is
  matched by exact colour (deterministic), not by gifenc's bucket cache.
- **The rasterizer lost a shape's last pixel column at a cell's right edge** (edges clamped to `w - 1`), so box-drawing
  lines came out dashed. Found by the export page's live preview, which draws a box; edges now clamp to `w`.
- **Turns count prompts and slash commands;** the player's `history: N` counts prompts, so the export converts.
- **On a page, fonts go to `document.fonts`;** in a Worker, to `self.fonts` (found by the production-build check).
- **The browser worker is a plain message handler,** which the real Web Worker wraps and the tests run in-process:
  the GIF from three workers equals one pass, byte for byte. The command's worker threads equal one thread on a real
  77-turn session (4 threads: 5.0 s against 11.6 s).
- In Vite, `@conversationjs/export` and `harfbuzzjs` stay out of dependency pre-bundling: they find their fonts, worker
  and WebAssembly next to their own files. A production build emits all of them as assets (checked with `vite
preview` in Chrome: an Arabic log exported line by line, joined, with colour emoji and CJK).

## Proposed design

### A package of its own: `@conversationjs/export`

- **Depends on `@conversationjs/core` only.** `react` and `redact` don't depend on it, and it doesn't depend on them.
- **Platform-neutral at its centre**, like `redact`'s library: the same code makes the frames, draws them and encodes
  the GIF in a browser Worker and in Node. Only the edges differ (below).
- **Its parts:**
    - `frames(player, { fps, from, to })`: the distinct frames and how long each is shown, from the player's virtual
      clock.
    - `drawFrame(frame, layout, theme, pixels)`: one frame into an RGBA buffer (see "Drawing" below).
    - `GifWriter`: the GIF's container (header, palette, frames at an offset, delays, loop), with gifenc's LZW for the
      pixels.
    - `exportGif(jsonl, options) → Promise<Blob>`, for the browser: runs all of the above in a Web Worker (the page
      stays responsive), reports progress, and can be cancelled (`AbortSignal`).
- **`conversationjs-export`, its command** (Node), as `redact` has `conversationjs-redact`:
  `conversationjs-export session.jsonl -o session.gif --turns 3 --theme light`. The same options as the page. It uses
  the processes the machine has for a long session (the segments the trial proved), and can mask secrets first by
  piping through `conversationjs-redact`.
- **In `@conversationjs/react`:** `useGifExport()`, the state of an export (progress, the result, errors) around
  `exportGif`. `react` gets `export` as an optional peer dependency, so an app that doesn't export pays nothing.
- **In the example app:** an "Export GIF" page with the session picked or dropped in, the options below, a progress
  bar, a preview of the result and a download.

### Drawing: the same pixels everywhere

With two versions, drawing text through the platform's canvas has two costs. Chrome, Firefox, Safari and a Node canvas
each anti-alias text differently, so the same log would make slightly different GIFs. And Node would need a native
canvas package: the one tried, `@napi-rs/canvas`, leaks the pixels it returns (the trial above).

Proposed instead: **a terminal is a grid of cells, so frames are drawn from a glyph atlas.**

- Each glyph is rasterized once, as an alpha mask per style (regular, bold, italic) and font size. A frame is the
  cells' backgrounds plus the glyphs' masks tinted with their colour, written into an RGBA buffer by plain TypeScript.
- **Glyphs are rasterized at run time from the font file** (the trial: 6–8 ms a session, 80–110 glyphs), so the
  browser and Node draw them identically, Node needs no native package for them, and a user's own font works the same
  way as ours. No build step.
- **Other characters** (CJK, emoji, rarer symbols) are rasterized on first use by the platform's canvas
  (`OffscreenCanvas` in the browser; in Node an optional canvas package, or a box if there is none), wide ones over
  two cells.
- **The palette becomes exact:** the only colours are the theme's, and each foreground over each background at a
  fixed number of alpha steps. Every pixel's palette index is known, with no colour search and no cache (the trial's
  nondeterminism goes away).
- It is also fast: only the rows that changed are drawn, and there's no per-frame readback from a canvas.

Tried: see "The renderer trial" above. The atlas was faster, smaller and lighter on memory, and looked the same; both
need bidi and wide-character support.

**Decided (decision 7): both renderers, chosen by the user; the atlas by default.** One option,
`renderer: 'atlas' | 'canvas'`: on `exportGif()`, `--renderer` on the command line, a selector on the page. Both take
the same drawing operations from the shared layout, so frames, layout, segments and the encoder stay common, and the
layout's fixes (bidi, wide characters) reach both.

|                        | `atlas` (default)          | `canvas`                                                       |
| ---------------------- | -------------------------- | -------------------------------------------------------------- |
| Output                 | the same bytes everywhere  | the platform's text engine: differs slightly by browser and OS |
| Speed, size, memory    | the trial's winner         | 2.6× slower, 16% larger                                        |
| Rare scripts and emoji | through the fallback chain | the system's fonts, as they are                                |
| Palette                | exact (from the theme)     | sampled from a few frames, each pixel matched to its nearest   |
| In the browser         | nothing extra              | `OffscreenCanvas`, built in                                    |
| On the command line    | nothing extra              | an optional canvas package; without it, a message saying which |
| Tests                  | byte for byte              | images compared with a tolerance                               |

The canvas in Node: `@napi-rs/canvas` leaks the pixels it returns, so either the export runs it in segment processes
(as the trial did) or another canvas package is used; to be checked when CVJ-42 is built.

### One theme for the DOM and the GIF

Today the colours live only in `styles.css` (`--cvj-*`), which neither a Worker nor Node can read. Proposed: the
themes become data in `core` (`THEMES.dark`, `THEMES.light`: colours, font, line height), the one source.
`styles.css` keeps its custom properties, and a test checks that they equal the data, so they can't drift apart. An
app's own `--cvj-*` overrides keep working for the DOM; for the GIF they are passed as a theme object.

### Font

The GIF has to look the same on every machine, so the font is never taken from the system. **The user picks it**
(decision 4): one of the fonts we provide (JetBrains Mono, OFL, already the second choice in `--cvj-font`; DejaVu Sans
Mono, which covers the most glyphs), or their own monospace font file (`--font-file` on the command line, a file
picker on the page). A character the font lacks falls back as above, drawn in its cell so it can't shift the columns.

From trial 3: behind the chosen font there is always **DejaVu Sans Mono as the symbols font** (JetBrains Mono, and
every other font tried, lacks Claude Code's spinner glyphs), then **Noto Sans Hebrew and Noto Sans Arabic** (26 KB and
238 KB), then the platform's canvas for CJK and colour emoji. A user's own font: TTF or OTF, one file per style (a
variable font gives only its default instance).

### Options

- **Which part:** a range of turns (`from`/`to`, as the server's `from: { turns: -N }`), and earlier history either
  left out or shown already printed (the player's `history` modes). By default the last 30 turns (decision 5), or any number, or `all`; not the whole session by default
  (the real-session trial above).
- **Speed** and **frames per second** (default 10; measured above: it costs little).
- **The working verbs:** the player already picks one of 58 per turn ("Clauding…", "Noodling…"), and 8 for "Churned
  for 25s", the same on every replay. Its `verbs` / `doneVerbs` options become export options (a list, or a file on
  the command line), so a user can bring their own list.
- **Size:** columns, rows, font size; the window's title bar on or off; dark or light.
- **Direction** (decision 9): `dir: 'ltr' | 'rtl' | 'auto'`, default `'ltr'`. `'rtl'` makes the whole terminal right to left,
  as an RTL page would: the bidi algorithm runs with a right-to-left base on every line, lines start at the right
  edge, the gutters (`●`, `⎿`, the diff's line numbers) and indents are mirrored to the right, the prompt box's `❯`
  and cursor start at the right, the token counter moves to the left. Lines that start with Arabic then read and
  stream naturally (they grow to the left from a fixed right edge); English lines are right-aligned. The DOM
  `Terminal` gets the same prop (today its screen is fixed to `dir="ltr"`; CSS mirrors its grid by itself), and the
  export's layout mirrors its columns to match; the two are checked against each other like the Unicode lines in
  trials 3 and 4. Part of CVJ-40 (the layout) and of `@conversationjs/react` (the `Terminal` prop).

    `'auto'` decides **line by line**, as HTML's `dir="auto"` does: each transcript line (a `Line`: a paragraph of text,
    a result line, a prompt) takes its direction from its first strong character (UAX #9, rules P2–P3; a line with none
    is left to right). An Arabic line is laid out as under `'rtl'` (right edge, mirrored gutter and indent), an English
    line as under `'ltr'`, in the same frame; every wrapped row of a line keeps the line's direction. The prompt box
    follows its input the same way. The window itself (title bar, status line, token counter) stays as under `'ltr'`.
    On the DOM `Terminal`, `dir="auto"` goes on each line's element and the prompt box (not on the screen), and its
    grid mirrors per line; the export's layout resolves each line with `getEmbeddingLevels(text, 'auto')` and mirrors
    that line's columns. For sessions that mix English and Arabic, `'auto'` is the natural choice.

- **A size estimate before encoding** (lines to print × bytes per line) and a cap that stops an export which grows past
  it, with a message saying which option would help.

### Redaction

The export package doesn't know about redaction ("no integration", the redaction design's decision 4). The example
page offers "Mask secrets first", which runs `@conversationjs/redact` in the browser before exporting, and, once
CVJ-36 is built, "Hide my home directory".

### Not in the first version

- **MP4/WebM** via WebCodecs (mediabunny, MPL-2.0): much smaller files, but not everywhere a GIF works.
- **The verb's shimmer:** drawn in plain accent colour, as the DOM does with `prefers-reduced-motion`.

## Proposed split into issues

Created in Jira 2026-11-29 as sub-tasks of CVJ-37:

1. **CVJ-39:** the theme as data in `core`, with the test that keeps `styles.css` in step.
2. **CVJ-40:** the renderers: the shared layout (wrapping, bidi, wide characters, gutters), the `atlas` renderer
   (rasterizer, shapes for box drawing, the fallback chain, the exact palette) and the `canvas` renderer behind one
   interface, the fonts (ours or the user's); checked against the DOM `Terminal` by snapshots.
3. **CVJ-41:** the encoder: `frames`, the theme palette, `GifWriter` with offsets; checked by decoding its output.
4. **CVJ-42:** the command, `conversationjs-export`: options, segments in parallel, progress on stderr.
5. **CVJ-43:** the browser part: the Worker (several for long exports), `exportGif`, progress and cancelling; `useGifExport` in
   `react`.
6. **CVJ-44:** the example page, with "Mask secrets first".
7. **CVJ-45:** the DOM `Terminal`'s `dir` prop (decision 9), in `@conversationjs/react`; checked against the export's layout.

1–3 are shared; 4 and 5 are the two versions and can go in either order.

## Open questions (for the user)

1. ~~Canvas or glyph atlas?~~ Answered: both, the atlas by default (decision 7).
2. ~~Arabic joining?~~ Answered: supported properly, by HarfBuzz (decision 8, trial 4).
3. **The verb list** the user found: to compare with ours (58 working verbs, 8 done verbs) and adopt as the default.
