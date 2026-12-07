# The player's controls, with search (CVJ-93)

Status: **built** (2026-12-07), on `feature/CVJ-93-player-controls` (CVJ-94 to CVJ-98). What building found is under
"Built".

## What it is

A ⋯ button in the terminal's title bar, beside play/pause, opens a bar of controls under the title bar. For now the bar
holds one control: search through the session, with the matches highlighted, a count, and arrows to go from one to the
next. It's off by default; a page turns it on with `showControls` (React) or `show-controls` (the Web Component), and
Get the code writes the option when it's on.

The user (2026-12-07): "some kind of control box to the player … at the top right corner of the terminal. When
clicked, then it's being expanded. Then I can see, for example, search bar, so I can search the conversation … I need
some bottom and top arrow for sliding the results. For now these controls would be only search bar … The scripted
version, when we exporting the code, it could come as param to the player, like show controls = true/false".

## Decisions (the user, 2026-12-07)

1. **A ⋯ (more) button, beside play/pause.** Not a gear (it reads as settings) and not a magnifier (wrong once the bar
   holds more than search). Order in the title bar: restart (with `showRestart`), play/pause, ⋯, then the page's own
   `actions`.
2. **The controls open as a bar under the title bar**, pushing the transcript down, as an editor's find bar does.
   Nothing in the conversation is covered. Not a floating box.
3. **Search covers the whole session**, not only what has played. Going to a match that hasn't played yet moves the
   playback there and pauses, so the match stays on screen. The reader presses play to go on from there; closing the
   bar doesn't resume.
4. **A switch in the bar: Messages / Everything.** Messages: the user's prompts (and slash commands) and the assistant's
   text. Everything: all the player can show, which is the messages, tool calls, their output (a match inside a
   collapsed block opens it), and thinking only when `showThinking` is on. A match is always something the reader can
   see.
5. **Plain text, with three toggles, all off by default:** Match case, Whole word, Regular expression. An invalid
   pattern shows its error in the bar in place of the count.
6. **Keys:** in the field, Enter goes to the next match and Shift+Enter to the previous one. Escape closes the bar and
   clears the highlights, and the focus goes back to the ⋯ button. Ctrl+F (Cmd+F on a Mac) opens the bar on the
   field, but only while the focus is inside the player. Everywhere else on the page the browser's own find works as
   usual.
7. **Live sessions:** as new turns arrive, their matches join the count ("3 of 12" becomes "3 of 14"); the current match
   and the scroll position don't move.
8. **The exported code sets only `showControls` / `show-controls`**, off by default. The scope and the toggles are the
   reader's choices in the bar, not the page author's.

## Decisions made while designing (confirmed by the user, 2026-12-07)

9. **Typing highlights; Enter or an arrow goes.** Typing in the field updates the highlights and the count (debounced,
   150 ms) but doesn't move the playback: pausing on every keystroke would be jarring. The first Enter, or ↓, goes to
   the first match in the session; ↑ goes to the last.
10. **The playback moves only when it must.** A match already drawn in the terminal is scrolled into view (to the
    middle), and playback pauses there. A match that isn't drawn (it hasn't played yet, or it's above the lines the
    terminal keeps: `maxScrollback`, or `rows` without scrollback) is reached by seeking to the moment its line
    settles. So stepping through matches already played never throws away what's on screen.
11. **Everything is the default scope.** "Find this word" usually means anywhere the reader can see it; Messages is the
    narrowing.
12. **Arabic: plain search ignores the vowel marks.** Without Regular expression, the harakat (U+064B–U+065F, U+0670)
    and the tatweel (U+0640) in the text are skipped, so `كتب` finds `كَتَبَ`. Marks in the query are dropped. With
    Regular expression the pattern is taken as written. See [the Arabic guide](../guides/arabic.md).
13. **Whole word is Unicode-aware.** JavaScript's `\b` only knows ASCII letters, so it would split Arabic or accented
    words. A word boundary here is "no letter, digit or `_` on that side" (`\p{L}`, `\p{N}`, with the `u` flag).

## How

### Core: where every line settles, and the search itself

Search can't use the frame: the frame holds only what has played. It reads the timeline instead.

- **`player.settledLines()`**: every line the replay settles so far, in order, each with its index in
  `frame.committed` and `at`, the playback position (ms) at which it is committed. To build it, the lines a phase
  commits come out of `commit()` into a pure `phaseLines(phase)`, used by both `commit()` and the index, so the two
  can't drift. The index is cached per phase and grows as the log is read. It stops at the first `run` phase still
  waiting for its tool's result (a live session's running tool): that block's lines aren't final yet. Hidden events
  (thinking with `showThinking` off, hidden tools) commit no lines, so they aren't searched: decision 4 comes for free.
- **`TranscriptSearch`** (new, `packages/core/src/search.ts`), framework-free so both renderers share it:

    ```ts
    const search = new TranscriptSearch(player, { expandable: true });
    search.set({ query: 'npm test', scope: 'everything', matchCase: false, wholeWord: false, regex: false });
    search.matches; // SearchMatch[], in order
    search.error; // the invalid pattern's message, or undefined
    search.current; // the match the reader is on, or undefined
    search.step(1); // the next match (or -1: the previous), wrapping; returns it
    search.refresh(); // the log grew: matches added, `current` kept
    ```

    A `SearchMatch` is `{ line, sub?, start, end, at }`: the line's index in `frame.committed`; for a match inside a
    collapsed block's full lines, `sub`, its index in that block's `expand()` lines; the match's UTF-16 offsets in the
    line's text; and `at`, where to seek to see it.

- **What a line's text is:** its spans joined (`lineText`). For a tool line, the tool's name, `(`, its argument, `)`, as
  the screen reader list already writes it, so `Bash` finds the tool. Gutters (`❯ ● ⎿`), diff line numbers and signs
  aren't text and aren't searched. A match never spans two lines.
- **Collapsed blocks:** with `expandable` on, Everything searches a block's full lines (`expand()`, built once and
  cached by the index) instead of its short ones, since the full lines are what the reader can open. With `expandable`
  off, only the short lines (they're all the player can show). Messages never reaches blocks.
- **The pattern:** one `RegExp` with the `gu` flags (plus `i` unless Match case), built from the query: escaped unless
  Regular expression, wrapped in the Unicode word boundaries with Whole word (decision 13), with the optional marks
  between letters for plain search (decision 12). Zero-length matches (`^`, `a*`) are skipped. At most 10,000 matches;
  past that the count reads "10,000+".
- **`markSpans(spans, ranges)`**: splits a line's spans where the matches start and end, marking each piece `match`
  or `current`. Both renderers draw it, so the highlights are the same in React and in the element.

### React

- **`useTranscriptSearch(controls)`** (new hook): a `TranscriptSearch` on the controls' player, refreshed when the log
  grows (the player's `subscribe`), with the bar's state (open, query, scope, toggles). Its `go(direction)` steps,
  then either asks the terminal to reveal a drawn match or seeks to `at`, and pauses either way (decision 10). Published,
  for a page that builds its own controls.
- **`TranscriptPlayer`** with `showControls` draws the ⋯ button (`aria-expanded`, `aria-controls`) and passes the bar
  to the `Terminal`.
- **`Terminal`** gets two props:
    - `toolbar?: ReactNode`, drawn between the title bar and the screen (decision 2).
    - `search?: { matches, current, reveal }`. `matches` and `current` become the marks on the lines that are drawn.
      `reveal` (a match, with a counter so the same match can be revealed twice) opens its block if it's collapsed and
      scrolls its line into view. `LineView` gets the line's marks as a prop; settled lines stay memoised, because a
      line's marks only change when the search does.
- **The follow logic** (`useFollowOutput`) stays as it is: a reveal scrolls up, which already means "stay where the
  reader put it", and playback is paused, so nothing pulls the view back down.

### The Web Component

The same, in plain DOM. `show-controls` joins the attributes that are off by default; `updateButtons()` adds the ⋯
button. `TerminalView` gets `setToolbar(node)` and `setSearch(matches, current, reveal)`, mirroring the React props;
a drawn line is redrawn when its marks change (the `Shown` record keeps them). The bar is built by a small
`SearchBar` class over the same `TranscriptSearch`.

### The bar

One row, wrapping to two on a narrow terminal:

```
[ Messages | Everything ]  [ Search the session…        ]  [Aa] [ab] [.*]   3 of 12  [↑] [↓]  [×]
```

- The field is `type="search"` with `dir="auto"`, so an Arabic query is typed right to left. The window's chrome stays
  left to right, as the title already is.
- The switch is two `aria-pressed` buttons in a labelled group; the toggles are `aria-pressed` buttons with names
  ("Match case", "Whole word", "Regular expression") and tooltips.
- The count is a polite live region: "3 of 12", "No matches", or the pattern's error. On a step it also reads the
  current line's text ("3 of 12: Bash(npm test)"), since the drawn transcript is hidden from screen readers.
- ↑ and ↓ are disabled when there are no matches; × closes the bar as Escape does.
- The highlights use two new theme properties, `--cvj-match` and `--cvj-match-current`, for both themes, with enough
  contrast against the transcript's colours.

### Get the code and the site

- `reactCode` writes `showControls` and `elementCode` writes `show-controls` when they differ from the default (off),
  as they already do for `showRestart`.
- The site's option forms (Get the code, the player page) get a "Controls (search)" checkbox, and the site's own
  player turns them on.

### Unchanged

- **The GIF export** doesn't draw the controls: a GIF has nothing to click.
- **The static build:** the bar starts closed, and nothing reads `window` while rendering.
- **Reduced motion:** the player starts paused with everything settled; search works the same.

## Tests

- **Core:** the scope (Messages against Everything; thinking only with `showThinking`); the toggles, each and
  combined; an invalid pattern; zero-length matches; Whole word on Arabic and accented words; Arabic with and without
  vowel marks; tool names; matches inside collapsed blocks with `expandable` on and off; `at` (after `seek(at)` the
  match's line is committed); a live log growing while `current` stays; the 10,000 cap. `phaseLines` against
  `commit()` on the fixture: the index and the finished replay's `committed` agree line for line.
- **React and the element (jsdom, with axe):** the ⋯ button opens and closes the bar; typing highlights without
  moving playback; Enter and Shift+Enter step and pause; a match not yet played seeks; a match in a collapsed block
  opens it; Escape closes, clears and returns focus; Ctrl+F inside the player opens the bar, and outside it doesn't;
  the live region's text; no axe violations with the bar open, in both themes.
- **The generators:** `showControls` and `show-controls` written only when on.

## Not now

- **Translating the bar's text.** Only the ⋯ button gets a label to translate now (`labels.controls`,
  `controls-label`), as play, pause and restart have. The bar's own strings wait until someone asks.
- **Other controls in the bar** (speed, theme, show thinking): the bar is built to take them, but the user asked for
  search only.
- **Marking collapsed blocks that hold matches.** Their matches count, and going to one opens the block. A mark on the
  closed block's header can come later.
- **Searching the parts of a long prompt the player cuts** (`limits.promptLines`): the player can't show them, so
  search doesn't find them.

## Built

- **The colours are theme data.** `matchBg`, `matchCurrentBg` and `matchCurrentFg` joined `ThemeColors`, which a test
  keeps equal to `terminal.css` (`--cvj-match-bg`, `--cvj-match-current-bg`, `--cvj-match-current-fg`). The current
  match is a solid band with dark text and an outline; the others a translucent band. The GIF export ignores them.
- **A second search didn't reveal its first match.** Clearing the reveal on a new search restarted its counter at 1,
  the value the terminal had already revealed, so the match was counted and announced but its block stayed closed and
  nothing scrolled. Found on the site's player, not by the tests (each searched once); the counter now only grows,
  and both renderers have a test that searches twice.
- **The bar is one markup in both renderers**, compared by the parity test like the terminal. The one difference
  allowed is React's: a controlled field mirrors its value into a `value` attribute. The ⋯ icon is one path in both.
- **The hook form of Get the code doesn't write the controls.** It draws its own play and restart buttons; adding
  search there would mean writing `useTranscriptSearch` and a bar into the reader's component. The site hides the
  checkbox for that form. The site's own main player is that form (the hook and a `Terminal`), so it wires
  `useTranscriptSearch` and `ControlsBar` by hand, showing how a page with its own controls does it.
- **Without scrollback** the terminal shows only its last rows. A match is brought there by seeking, but a match high
  in a long block can sit above them, where no scrolling reaches it.
