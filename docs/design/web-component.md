# A Web Component: `<conversation-player>`, for every framework and plain HTML (CVJ-52)

Status: **done** (2026-11-30): CVJ-53 to CVJ-59, merged into `development` as PR #9. What building changed or found is under "Built".

**The preview moved (2026-12-08, CVJ-99):** the site's Get the code no longer runs code. Its preview (the runner, the
HTML preview, the page's player, the sidebar's transport) is an app of its own, the live code preview at
[play.conversationjs.dev](https://play.conversationjs.dev), in the repository `sdlctools/sdlctools-conversationjs-live-code-preview`;
the page links there with its options. What follows about running the code describes that app; the site's own preview
is now the library's player drawn from the options (CVJ-104). See
[`live-code-preview.md`](live-code-preview.md).

## What it is

conversationjs is usable today only from React: `@conversationjs/core` has no dependencies and runs anywhere, but the
terminal that draws a session is a React component. A developer with an Angular, Vue or Svelte app, or a plain HTML
page, would have to draw it themselves.

This adds **one custom element, `<conversation-player>`**, that works in all of them:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/@conversationjs/element/+esm"></script>
<conversation-player src="/conversations/0f3c….jsonl" theme="light" start-at="28000" loop></conversation-player>
```

Options are attributes, and the element is controlled like `<video>`: methods (`play()`, `pause()`, `seek()`),
properties (`position`, `duration`, `playing`) and events (`play`, `pause`, `timeupdate`). Every framework binds to
those natively. The user's words: "what if they have, I don't know, Angular application or other, so I mean that can
be distributed by just a plain lib, and how should we present it?"

## Decisions (the user, 2026-11-30)

1. **A Web Component**, one implementation for every framework and plain HTML, distributed as a plain library (npm,
   or a `<script>` tag from a CDN).
2. **Two renderers.** The React terminal stays as it is ("Let's leave React if it works… until we decide to merge"),
   and the element gets a plain-DOM renderer of its own. A test holds the two to the same DOM.
3. **The React package keeps serving React 18.** A custom element works fully only from React 19 (18 passes string
   attributes only; properties and the element's events need a ref). So the code page's React tab keeps generating
   `TranscriptPlayer`, not the element. _Changed 2026-12-05 (CVJ-89): the React tab offers both, the element for
   React 19; [react-element.md](react-element.md)._
4. **No per-framework wrappers at first** (a typed Angular component, a Vue component): they'd be a thin layer over the
   element, added if people ask.
5. **The code page gets a framework switcher**: HTML (the element), React (`TranscriptPlayer`, as now), Vue, Angular,
   Svelte.
6. **The name is `<conversation-player>`**; the class is exported, so a page with a clash can register it under
   another name.
7. **The sub-tasks merge into `feature/CVJ-52-web-component` without asking**, each when it's done and checked, as for
   CVJ-37 and CVJ-46; the user reviews the whole at the end.
8. **The page is "Get the code", at `#code`**; `#react` still opens it.

## Built

- **CVJ-53 (2026-11-30):** the stylesheet is `packages/core/src/terminal.css`, exported as
  `@conversationjs/core/terminal.css`; react's build copies it to `dist/styles.css`. The theme test moved to core.
- **CVJ-54 (2026-11-30):** `TerminalView` (`packages/element/src/render/`). The parity test plays the sample and a
  scripted session (Arabic and mixed text, a long output to expand, an error, thinking) through both renderers under
  six sets of options, compares the DOM after every frame, and clicks and presses Ctrl+O in both. The only
  normalisation beyond attribute order and text-node splits: React leaves an emptied `style=""` behind.
- **CVJ-55 (2026-11-30):** `Playback` (`packages/element/src/playback.ts`), tested on a clock the test moves.
- **CVJ-56 (2026-11-30):** `<conversation-player>` (`packages/element/src/element.ts`), as above, with what building
  found: the window's title is **`window-title`** (`title` is HTML's, a tooltip over the whole element), and the
  element doesn't redefine HTML's `dir` property, it reads the attribute. A **`client`** property shares one
  `TranscriptClient` between several players (and lets tests stand in for the server). A property a framework sets
  before the element is defined is passed on when it connects. Its terminal is `part="terminal"`, so a page themes it
  with `conversation-player::part(terminal) { --cvj-accent: … }` (custom properties set on the host lose to the
  theme's, which are declared inside). The stylesheet is inlined at build time (a small `?raw` plugin in
  `tsdown.config.ts`; Vite reads `?raw` itself). Checked in Chrome on a plain page with no build step (an import map
  standing in for jsDelivr): playing, `pause()`/`seek()` from the page, events, `::part` theming.
- **CVJ-57 (2026-11-30):** `elementCode()` in `@conversationjs/element/code` (HTML, Vue, Angular, Svelte). The layout
  printer moved to core as `@conversationjs/core/code-layout` (the element's generator can't depend on react).
  Checked: Prettier's own output for every framework (with the Svelte plugin), Vue's compiler (the tag a custom
  element), Svelte's compiler, Angular's template parser and a typecheck against `@angular/core`, the HTML playing in
  jsdom. Building found: Angular interpolates `{{…}}` in an attribute even after entities are decoded, so such a
  value is bound as a string literal (`[attr.window-title]="'…'"`), and everything inside the component's template
  is escaped for the template literal too; Prettier's Svelte plugin writes every attribute in double quotes, so a
  `"` there is always `&quot;`; Vue and Svelte set a defined element's static attributes as properties
  (`el.loop = ""`), so the element's boolean properties read a string as the attribute would (a fix to CVJ-56).
- **CVJ-58 (2026-11-30):** "Get the code" at `#code` (`#react` still opens it), `examples/react-demo/src/CodePage.tsx`:
  framework tabs (HTML first), React's forms as before, HTML with a "From the CDN" choice, a Vue setup note. The HTML
  preview (`HtmlPreview.tsx`) puts the markup in the page (its `<script>` tags left out) with the page's own
  `<conversation-player>`: the library's class from the new `@conversationjs/element/class` entry (no auto-define),
  subclassed through the element's new extension point, `sourceForUrl(url, follow)`, to read the page's log. Vue,
  Angular and Svelte are read-only; their preview is the same player in plain HTML. The sidebar drives the element
  through the bridge's own `PreviewControls` (the element and React's controls both have it; the element now exposes
  `player`). Found in Chrome: the sidebar passed `player.toggle` bare, which works for React's closures but not for
  the element's methods (they need their `this`, as a media element's do); now called as methods, with a test that
  clicks the sidebar's buttons. Checked in Chrome: every tab, pause and seek from the sidebar kept across tabs and
  between the HTML and React previews, a hand edit of the HTML running.
- **CVJ-59 (2026-11-30):** the element's README (plain HTML and the CDN, Angular, Vue, Svelte, React 18 and 19,
  attributes, controlling it, theming with `::part`, extending it), the root README and `ARCHITECTURE.md`.

## Proposed design

### A package of its own: `@conversationjs/element`

- **Depends on `@conversationjs/core` only**, like `export`. Nothing depends on it.
- **Its parts:**
    - `TerminalView`: the plain-DOM renderer. Given a `Frame` and the terminal's options, it updates a DOM tree that is
      **the same as the React `Terminal`'s**: the same elements, classes (`cvj-*`), attributes and accessible names, so
      one stylesheet serves both. Settled lines are added, never redrawn (as `LineView` is memoised); the moving lines
      are redrawn each frame. It brings the React terminal's behaviour with it: scrolling like a terminal (following
      new output, staying put when scrolled up), expanding a tool call on a click and all of them with Ctrl+O, the
      screen-reader list, `dir`.
    - `Playback`: drives a core `Player` with `requestAnimationFrame`, the job `useTranscriptPlayer` does in React:
      play, pause, seek, restart, skip to the end, speed, `startAt`, `prefers-reduced-motion`. Framework-free, so it
      could later move to core and serve the React hook too (when the renderers merge).
    - `ConversationPlayerElement`: the custom element, a shadow root with the shared stylesheet, `Playback` and
      `TerminalView` inside, a play/pause button in the title bar (as `TranscriptPlayer` has).
- **Registering:** `import '@conversationjs/element'` defines `<conversation-player>` (once; a page that already has
  it keeps it). The class is exported for subclassing or another name: `customElements.define('my-player',
class extends ConversationPlayerElement {})`. Safe to import during server rendering (it defines nothing without
  `customElements`).
- **The CDN:** the npm package is enough. jsDelivr's `/+esm` serves it as one ES module with core resolved, so a page
  needs no build step.

### The stylesheet, shared

The terminal's stylesheet moves from `@conversationjs/react` to `@conversationjs/core` (`terminal.css`, exported as
`@conversationjs/core/terminal.css`): core already holds the themes as data, and a test keeps the stylesheet's theme
variables equal to them. The React package's build copies it to its `styles.css`, so `@conversationjs/react/styles.css`
keeps working, unchanged. The element's build inlines it as a string and adopts it into its shadow root (a
constructable stylesheet). Theming still works from outside: custom properties (`--cvj-*`) cross the shadow boundary.

### The element's interface

**Attributes**, the same options as `TranscriptPlayer`, in kebab case:

| Attribute                                           | Meaning                                                                             |
| --------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `src`                                               | The log's URL (`fromUrl`); `follow` follows it as it grows                          |
| `server`, `session`                                 | A live session from `@conversationjs/server` (`session` empty: the newest)          |
| `title`, `theme`, `rows`, `dir`, `label`            | As the `Terminal`'s props                                                           |
| `chrome`, `scrollback`, `show-tokens`, `expandable` | On by default; `="false"` turns one off                                             |
| `speed`, `history`, `start-at`                      | As the player's options (`history`: `animate`, `instant` or a number of turns)      |
| `loop`, `show-thinking`, `show-restart`             | Off by default; present turns one on                                                |
| `autoplay`, `reduced-motion`                        | `autoplay="false"` starts paused; `reduced-motion="ignore"` plays under the setting |

On-by-default options can't use HTML's "present means on" alone, so they read `="false"` as off: the convention
custom elements commonly use. The generator writes them that way.

**Properties:** `source` (a `TranscriptSource`, for any source core can make) and `log` (a log's text) for setting
the session from code; every attribute as a property (`theme`, `startAt`…); read-only `position`, `duration`,
`playing`, `status`, `meta`.

**Methods:** `play()`, `pause()`, `toggle()`, `restart()`, `seek(ms)`, `skipToEnd()`.

**Events** (named as a media element's, so they read familiarly): `play`, `pause`, `ended`, `timeupdate` (at most
4 times a second while playing, and on a seek), `loadeddata` (the log's history is read), `error`.

### The code page: "Get the code"

The React code page becomes **Get the code** (`#code`; `#react` still opens it), with a framework switcher above the
editor. The options, the sidebar's player controls and the preview stay; only the code changes.

- **The generator:** `@conversationjs/element/code` writes HTML, Vue, Angular and Svelte, all with the element;
  `@conversationjs/react/code` keeps writing React. The page picks by tab. Each writes only what differs from the
  defaults, and the element's defaults are the React components' (a test keeps them equal).
- **Running edits:** the HTML and React tabs run what the editor holds. HTML goes into the preview as it is, with the
  page's own `<conversation-player>` (whose `src` reads the page's log, as `fromUrl` does in the React preview).
  Running edited Vue, Angular or Svelte would need each framework's compiler in the page; those tabs' editors are
  read-only, and the preview shows the element with the same options, saying so.
- **The sidebar's controls** drive the element as they drive `TranscriptPlayer` now (the bridge gets a small
  interface both satisfy).

### Checks

- **Parity:** the same frames drawn by `TerminalView` and by the React `Terminal`, the DOM compared (normalised:
  attribute order, React's markers), over the sample and the fixtures: prompts, tools running and done, results,
  diffs, expanded blocks, the status line, `dir`, `scrollback` off.
- **The element in jsdom:** attributes and properties, methods, events, a live session through a fake server,
  `startAt`, `prefers-reduced-motion`, define twice.
- **The generated code:** laid out as Prettier lays it out (HTML, Vue, Angular's TypeScript, Svelte); it compiles
  (Vue's `@vue/compiler-sfc`, Svelte's compiler, Angular's template through TypeScript), all as dev dependencies only.
- **In Chrome:** the element on a plain page from the built package, the code page's tabs, and the CDN form through a
  local server.

## Proposed split into issues

Created in Jira 2026-11-30 as sub-tasks of CVJ-52, each on `feature/CVJ-n-…` merged into `feature/CVJ-52-web-component`:

1. **CVJ-53, the shared stylesheet:** `terminal.css` moves to core; react copies it; the theme test follows it.
2. **CVJ-54, the renderer:** `TerminalView`, with scrolling, expanding, the screen-reader list, and the parity test against the
   React `Terminal`.
3. **CVJ-55, playback:** `Playback` (play, pause, seek, speed, `startAt`, reduced motion).
4. **CVJ-56, the element:** `<conversation-player>`, attributes, properties, methods, events, live sessions, registering.
5. **CVJ-57, the generator:** `@conversationjs/element/code` (HTML, Vue, Angular, Svelte) and its checks.
6. **CVJ-58, the page:** Get the code, the framework switcher, the HTML preview, the sidebar for the element.
7. **CVJ-59, the docs:** the element's README (plain HTML and the CDN, Angular, Vue, Svelte, React 19), ARCHITECTURE.

1 comes first; 2 and 3 can go in either order; 4 needs both; 5 and 6 after 4.

## Open questions (for the user)

1. ~~The element's name~~ Answered: `<conversation-player>` (decision 6).
2. ~~The sub-tasks' branches~~ Answered: as before (decision 7).
3. ~~The page's name~~ Answered: Get the code, `#code` (decision 8).
