# Arabic in the GIF export: how it works and how to handle it

This guide is for whoever builds or changes the export's layout and renderers (CVJ-40). It explains what makes Arabic
different from the scripts a terminal usually draws, what conversationjs does about each difference, and how to
check it. Everything here was tried in trial 4 of CVJ-37 (2026-11-30); the results are at the end, and the trial
itself in `docs/design/export.md` ("Trial 4").

"Arabic" here means **every language written in the Arabic script**: Arabic, Persian, Urdu, Kurdish (Sorani), Pashto,
Sindhi, Uyghur and others. They share the rules below; they differ in letters (Persian adds `پ چ ژ گ`, Urdu `ٹ ڈ ڑ ں ہ
ے`), digits, and punctuation.

## What makes Arabic different

![The four forms of some Arabic letters, and a word built from them](../images/gif-export/arabic-letter-forms.png)

1. **Letters join, and change shape when they do.** Arabic is cursive: most letters connect to their neighbours, and
   each letter has up to four forms: **isolated**, **initial** (joined only to the next letter), **medial** (joined on
   both sides) and **final** (joined only to the previous one). Unicode encodes the letter once (`ب`, U+0628); which
   form to draw depends on the letters around it. Drawing each letter in its isolated form, one per cell, gives a row
   of disconnected letters that is hard to read.
2. **Not every letter joins on both sides.** Unicode gives each character a _joining type_:
    - **D**, dual-joining (`ب ت ع ه ي` …): joins to the letter before and after;
    - **R**, right-joining (`ا د ذ ر ز و` …): joins only to the letter before it, so the next letter starts afresh;
    - **U**, non-joining (`ء`, and the zero-width non-joiner);
    - **C**, join-causing (the tatweel `ـ` and the zero-width joiner): joins on both sides without being a letter;
    - **T**, transparent (vowel marks): ignored when deciding the forms of the letters around them.
3. **Lam + alef must become a ligature.** `ل` followed by an alef (`ا أ إ آ`) is always written as one shape, `لا`.
   It is not optional (OpenType calls it `rlig`, a _required_ ligature).
4. **Vowel marks sit on top of (or under) letters.** The harakat (`َ ُ ِ ّ ْ ٰ` …) are combining marks: each belongs
   to the letter before it and has to be positioned on it, by the font's anchor data (OpenType `GPOS` mark-to-base).
   Drawing a mark at its own position, after the letter, scatters dots around the word.
5. **Right to left, with left-to-right numbers.** Arabic letters are strongly right to left (bidi class `AL`). Numbers
   inside Arabic text still read left to right; after an `AL` letter, European digits (`123`) are treated as Arabic
   numbers (`AN`), which changes how the neutral characters around them are ordered. Brackets are mirrored in a
   right-to-left run: a logical `(` is drawn as `)`.
6. **Three sets of digits.** European `0–9`, Arabic-Indic `٠–٩` (U+0660) and the Persian/Urdu forms `۰–۹` (U+06F0).
   All three read left to right inside right-to-left text.
7. **Its own punctuation.** `،` (comma), `؛` (semicolon), `؟` (question mark), `۔` (Urdu full stop). They belong
   to the word before them.
8. **Zero-width characters change the result.** The zero-width non-joiner (U+200C) is part of Persian spelling: `می‌خواهم`
   ("I want") is two pieces, `می` and `خواهم`, and the `ی` must take its _final_ form, not medial. Dropping the ZWNJ
   (as layouts usually drop zero-width characters) joins letters that must not join.
9. **Tatweel stretches a joint.** `کتـــاب` uses the tatweel (U+0640) to lengthen the connection; it joins on both
   sides and takes a cell of its own.

## What the reference does

The export draws what the DOM `Terminal` shows, so the reference is the browser: a `dir="ltr"` element in a monospace
font. The browser runs the Unicode bidirectional algorithm on each line with a left-to-right base, shapes each run of
Arabic text with the font's OpenType tables (`init`, `medi`, `fina`, `rlig`, mark positioning), and lays the shaped
glyphs out at their natural widths. In DejaVu Sans Mono, the default font, every Arabic glyph is exactly a cell wide
(1,233 units, the same as `M`), so the DOM's Arabic lines up with the grid almost as the export's does.

Terminals differ: some draw isolated letters in logical order, some reorder and join them in their cells. Claude Code
prints the same characters to all of them, so the GIF follows the DOM, not any one terminal.

## The pipeline

```mermaid
flowchart LR
    T["a line of text"] --> G["grapheme clusters<br/>(a letter with its marks is one)"]
    G --> W["cell widths<br/>(0, 1 or 2)"]
    W --> B["bidi levels<br/>(the whole logical line,<br/>LTR base: AL, AN…)"]
    B --> M["Arabic words<br/>(letters, marks, tatweel,<br/>ZWJ/ZWNJ, punctuation)"]
    M --> R["wrap at spaces,<br/>reorder each row"]
    R --> S["shape each word<br/>(HarfBuzz)"]
    S --> A["rasterize into<br/>the word's cells"]
```

The order matters:

- **Bidi levels are resolved on the whole logical line**, before wrapping; each wrapped row is then put in display
  order (UAX #9, rule L2). Resolving per row gives wrong results when a right-to-left run is cut by a line break.
- **Words are formed before wrapping**, so a line breaks between words, not inside one.
- **Shaping works on logical text.** HarfBuzz is given the word as typed and returns its glyphs right to left; the
  layout only places the word as a whole.
- **Digits never join a word.** Shaping a word right to left would reverse `٤٥٦`; the bidi step already orders digits.

## The strategies tried

|        | Strategy                                              | How                                                                                                                                                                                 | Result                                                                                                                                                  |
| ------ | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A0     | **None** (before trial 4)                             | one isolated letter per cell                                                                                                                                                        | unreadable: no joining, no ligatures, scattered marks                                                                                                   |
| A      | **Joined forms per cell**                             | the joining rules pick each letter's form; it is replaced by its _presentation form_ (U+FB50–FDFF, U+FE70–FEFF) and drawn in one cell; lam-alef becomes its ligature over two cells | joined, close to the DOM for Arabic, Persian and Urdu; marks need a shaper; Kurdish, Pashto and Sindhi letters without presentation forms stay unjoined |
| B      | **Whole words, HarfBuzz, a proportional Arabic font** | each word shaped by HarfBuzz with Noto Sans Arabic, fitted into its cells                                                                                                           | perfect shapes, but narrow words leave wide gaps in a monospace grid                                                                                    |
| **B′** | **Whole words, HarfBuzz, the monospace font first**   | each word shaped by HarfBuzz with the chosen monospace font (DejaVu Sans Mono), or with Noto Sans Arabic when that font lacks a letter (Urdu's `ٹ ہ`)                               | **closest to the DOM**: joining, ligatures, marks, every Arabic-script language; identical in Node and the browser                                      |
| C      | **Whole words, the platform's canvas**                | the canvas renderer draws each word with `fillText` and lets the platform shape it                                                                                                  | as good as B′, but depends on the platform's fonts (the `canvas` renderer does this anyway)                                                             |

![The DOM and strategies A and B′ in Chrome](../images/gif-export/arabic-dom-vs-renderers.png)

_The test lines as Chrome's DOM draws them (top), and as strategies A and B′ draw them in a Web Worker. Pixel hashes
in the labels: the same as in Node._

### How strategy A works (no shaping engine)

Strategy A needs no shaping engine, only Unicode, which makes it a useful fallback:

1. **The forms come from Unicode itself.** Each presentation form decomposes (NFKC) to its base letter, and the
   forms of one letter are consecutive in the Unicode blocks: isolated, final, initial, medial. Grouping U+FB50–FDFF
   and U+FE70–FEFF by base letter gives every letter's forms, and the size of the group gives its joining type (4
   forms: D; 2: R; 1: U). Groups whose base is lam + an alef are the lam-alef ligatures. No data table is shipped.
2. **Choosing a form**, for a letter of type D or R, looking at the clusters before and after it (a cluster carries
   its marks, so marks are already skipped):
    - it joins the previous letter if that letter is D or C;
    - it joins the next letter if that letter is D, R or C (and the current letter is D);
    - D: both → medial, previous only → final, next only → initial, neither → isolated; R: previous → final, else
      isolated. A ZWNJ is type U and stops a join on either side.
3. **Lam + alef** → the ligature's isolated or final form (final when the lam joins the letter before it), drawn
   over the two cells the letters had.

Its limits:

- **118 letters of the Arabic blocks have no presentation forms**, so strategy A can't join them, and treats them as
  non-joining, which also breaks the joins of the letters next to them. They include Kurdish (Sorani) `ڕ ڵ ێ`, Pashto
  `ځ څ ڼ ښ ږ` and Sindhi `ڏ ڊ`. Arabic, Persian and Urdu letters all have forms.
- Marks are drawn unpositioned unless a shaper places them (the trial used HarfBuzz for letters with marks).
- The font must contain the presentation forms (DejaVu Sans Mono and Noto Sans Arabic do).

### How strategy B′ works (HarfBuzz)

[HarfBuzz](https://harfbuzz.github.io/) is the shaping engine of Chrome, Firefox, Android and LibreOffice; its
WebAssembly build, [harfbuzzjs](https://github.com/harfbuzz/harfbuzzjs) (MIT, 434 KB), runs unchanged in Node and in a
browser Worker.

1. The layout hands each Arabic word to the shaper: `buffer.addText(word)`, `guessSegmentProperties()` (direction
   right to left, script Arabic), `shape(font, buffer)`.
2. If any glyph comes back as 0 (`.notdef`, a letter the font lacks), the word is shaped again with the next font:
   the chosen monospace font, then Noto Sans Arabic.
3. Each glyph's outline comes from `font.glyphToPath(id)` (an SVG path in font units, y up), placed at the running
   advance plus the glyph's offsets (that is where marks get their position), scaled to the font size.
   Checked on Pashto (`پښتو ژبه ځای څنګه`), Kurdish (`ڕۆژ باڵندە کوردی`), Sindhi (`سنڌي ٻولي ڏينهن`) and Urdu words:
   DejaVu Sans Mono lacks letters in most of them, and Noto Sans Arabic shaped every one with no missing glyph. (`ڕۆژ`
   stays unjoined, correctly: its three letters all join only to the right.) So the fallback font is not optional.

4. The word is centred in its cells, or squeezed horizontally if it is wider. It is rasterized like any glyph and
   cached by its text, so a word is shaped once per export.

## Implementation checklist (CVJ-40)

- [ ] Split text into **grapheme clusters** (`Intl.Segmenter`); a letter and its marks are one cluster.
- [ ] Keep **ZWJ and ZWNJ** until words are formed (they are zero-width, so drop them only after). Note that
      `Intl.Segmenter` attaches them to the cluster _before_ them (they extend graphemes): `ی‌` is one cluster. A
      strategy that looks at clusters (A) must check for a joiner inside the cluster, not only for a joiner cluster;
      HarfBuzz sees the word's text and needs nothing special. (Found while building CVJ-40: the trial's check had
      split text by code point and missed it.)
- [ ] Resolve **bidi levels on each logical line** with a left-to-right base (as the DOM `Terminal`), using a full
      UAX #9 implementation (bidi-js, MIT); reorder each wrapped row; mirror brackets in right-to-left runs.
- [ ] Form **Arabic words**: maximal runs of Arabic-script letters, their marks, tatweel, ZWJ/ZWNJ, plus Arabic
      punctuation after them (`، ؛ ؟ ۔`); **never digits**.
- [ ] A word takes **as many cells as its clusters** (lam-alef keeps two).
- [ ] Shape words with **HarfBuzz**: the chosen font first, then Noto Sans Arabic; centre in the cells, squeeze if
      wider; cache by word and style.
- [ ] Load HarfBuzz **only when the log has Arabic-script text**, and with a dynamic `import()`: a static import of
      harfbuzzjs in a Vite-served Worker never finished in the trial (its top-level `await` initializes the WASM).
- [ ] The **prompt box** uses the same steps as the transcript: an Arabic prompt is typed right to left, joined.
- [ ] The `canvas` renderer draws each Arabic word with one `fillText` (the platform shapes it), fitted into its
      cells; never letter by letter.
- [ ] Bundle **Noto Sans Arabic** (238 KB) as the Arabic fallback font.

## Testing

The trial's test lines cover each rule above (`examples/private/gif-export-trial-4/scripts/lines.mjs`):

| Line                                           | Checks                                     |
| ---------------------------------------------- | ------------------------------------------ |
| `مرحبا بالعالم — كتاب، مكتبة، سلام`            | joining, R and D letters, Arabic comma     |
| `لا إله إلا الله، لأن، الآن`                   | lam-alef ligatures with every alef         |
| `بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ`                       | vowel marks, shadda, superscript alef      |
| `كتـــــاب — ســلام`                           | tatweel                                    |
| `العدد 123 والعدد ٤٥٦ وفارسی ۷۸۹ (in main.ts)` | three digit sets, `AN`, LTR text after RTL |
| `می‌خواهم یک فایل پیدا کنم — گزارش، چاپ، ژاله` | Persian letters, ZWNJ                      |
| `اردو میں ٹیسٹ، ڈیٹا اور ہاں`                  | Urdu letters (font fallback)               |
| `هل (نعم) أم لا؟ نعم، بالتأكيد.`               | mirrored brackets, Arabic question mark    |
| `const greeting = "مرحبا"; // تحية`            | Arabic inside code                         |

What to check, and how:

- **Against the DOM:** the same lines in a `dir="ltr"` element, in the same font, side by side (the trial's browser
  page does this). Word order and shapes must match; spacing between words differs (below).
- **Joining unit tests** (no images needed): the code points strategy A produces, e.g. `می‌خواهم` must give
  `FEE3 FBFD 200C FEA7 …` (final `ی` before the ZWNJ, initial `خ` after it) and `میخواهم` must give `FEE3 FBFF FEA8 …`.
- **No `.notdef`:** after shaping, no glyph id is 0 for the bundled fonts.
- **The same pixels everywhere:** a hash of the rendered frame's palette indices is the same in Node and in the
  browser (it was, for both A and B′).

## Known limits

- **Gaps between words.** The grid gives a word one cell per letter; joined Arabic is narrower than that, so a word
  sits centred in a slightly wider space than in the DOM. Filling the space by stretching joints with tatweel
  (kashida justification, a real Arabic typesetting technique) is a possible improvement.
- **With `dir: 'ltr'` (the default), lines that start with Arabic grow leftwards while they stream**: with a
  left-to-right base, the first words move right as more arrive. For mostly Arabic sessions, choose **`dir: 'rtl'`**
  (decision 9 in the design): the whole terminal becomes right to left, as an RTL page, on the DOM `Terminal` and
  in the export alike. Lines then start at the right edge and grow leftwards from it; gutters, indents and the prompt
  box are mirrored; English lines are right-aligned. The bidi step takes the base direction from the option
  (`getEmbeddingLevels(text, dir)`), and everything after it (word forming, shaping, the reorder of each row) is
  unchanged. For sessions that mix English and Arabic, **`dir: 'auto'`** decides line by line from each line's first
  strong character (UAX #9, P2–P3), as HTML's `dir="auto"`: Arabic lines start at the right, English lines at the
  left, in the same frame.
- **The cursor** of an Arabic prompt is drawn at the right end of the text; it belongs at the left (the logical end).
  With `dir: 'rtl'` the prompt box starts at the right and the cursor follows the text's logical end.
- **Bold and italic Arabic** are drawn in the regular weight (Noto Sans Arabic Regular is the only Arabic fallback
  bundled).
- **Nastaliq**, the usual style for Urdu, is not available; Urdu is drawn in Naskh (Noto Sans Arabic), which is
  readable but not what Urdu readers expect.
- **A word longer than a line** is cut between letters, and each piece is shaped separately.

## References

- [UAX #9, the Unicode Bidirectional Algorithm](https://www.unicode.org/reports/tr9/)
- The Unicode Standard, chapter 9.2 (Arabic), and the joining data,
  [`ArabicShaping.txt`](https://www.unicode.org/Public/UCD/latest/ucd/ArabicShaping.txt)
- [UAX #29, text segmentation](https://www.unicode.org/reports/tr29/) (grapheme clusters) and
  [UAX #11, East Asian width](https://www.unicode.org/reports/tr11/)
- [Arabic & Persian Layout Requirements](https://www.w3.org/TR/alreq/) (W3C)
- [HarfBuzz](https://harfbuzz.github.io/) and [harfbuzzjs](https://github.com/harfbuzz/harfbuzzjs)
- [bidi-js](https://github.com/lojjic/bidi-js)
