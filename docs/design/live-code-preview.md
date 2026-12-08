# The live code preview, as its own app (CVJ-99)

Status: **built** (2026-12-08) on `feature/CVJ-99-live-code-preview` (CVJ-101, CVJ-102, CVJ-103 merged in), and the
app in `../conversationjs-live-code-preview` (CVJ-100), pushed to `sdlctools/sdlctools-conversationjs-live-code-preview`
(2026-12-08). The user approved decisions 4
to 9 as proposed, and the sub-tasks' merge into the story branch without asking. What building found is under "Built".

## Why

A repository scanner ([scanrepo.dev](https://www.scanrepo.dev/scan/github/sdlctools/conversationjs)) rates this
repository critical for one line: `new Function(...)` in `examples/react-demo/src/react-code/runner.ts`, the Get the
code page's preview, which compiles the editor's TSX and runs it (`react-code.md`, decision 1, "Safety"). It is a
playground's eval, and it was never reachable from a link: the page runs only what its editor holds. But the
repository is the library's, and a reader (or a tool) deciding whether to install `@conversationjs/*` sees a critical
finding first.

The user (2026-12-08): "We will keep this page get the code, but without the live preview. and we will give a link to
constructor which will be a separate application just for getting the conversationjs code. So we will get rid of this
critical finding."

## Decisions

The user's (2026-12-08):

1. **The site's Get the code has no preview at all**: neither the React preview (which runs the code) nor the HTML one
   (which puts the editor's markup into the page). It keeps the framework switcher, the options, the editor, Copy,
   Download, the install line and where the log goes, and gains a **Live preview** link. (Not chosen: a player drawn
   by the site from the options, without the code.) **Changed the same day, decision 10.**
2. **The playground is a separate app in its own repository**, `conversationjs-live-code-preview` (a folder beside
   this repository, `../conversationjs-live-code-preview`, then `sdlctools/sdlctools-conversationjs-live-code-preview` on
   GitHub), a one-page app with the same Get the code view and its running preview.
3. **It is published at a subdomain, `play.conversationjs.dev`**, by its own GitHub Pages workflow. The DNS record
   (a CNAME to `sdlctools.github.io`, on Cloudflare) and the repository's Pages custom domain are the user's to set.

Proposed by the agent, approved by the user (2026-12-08):

4. **The app is built on the published packages**, `@conversationjs/react` and `@conversationjs/element` from npm
   (`^0.1.5`: the release with the player's controls and search), not on this repository's sources. It previews what a
   developer installs; an option a release adds reaches the app when its dependency is bumped.
5. **The link carries the options, never code.** The site opens `https://play.conversationjs.dev/?…` with the page's
   options as query parameters (below); the app writes the code again from them with the same generators. A link can
   still not run anything but generated code, and every value is checked on arrival: a parameter the app doesn't know,
   or a value outside its set, is dropped, and the generators quote every string they write (`jsString`, the
   attribute quoting). Hand edits on the site don't travel; the link's note says so.
6. **The sidebar's player (transport, "Start here") stays with the preview, in the app.** The site, with no player to
   scrub, gets a **Start at** field (seconds) under What to show. **Replaced by decision 10:** the site has a player
   again, and its transport with it.
7. **The site's editor stays editable for every framework.** It was read-only for Vue, Angular and Svelte because their
   preview couldn't follow the edits; with no preview, an edit only changes what Copy and Download take. The "Edited
   by hand" note and "Reset to the options" stay.
8. **The live form, in the app, shows its code and a note**: a static host has no `@conversationjs/server` to read
   sessions from (`react-code.md`, decision 8). The note points to the site's repository for running it locally.
9. **The sample session is copied into the app** (`public/sample-session.jsonl`, the made-up `fixtures/` session); a
   dropped log stays in the browser, as on the site.

The user's, later the same day (2026-12-08), after asking whether the site couldn't show the player as the Player tab
does: "let's keep the live editing version as we just did (for this, to whom it is important to see their code
edits), but the main page will get the player just like you said."

10. **Get the code on the site has a preview again, driven by the options, not by the code (CVJ-104).** The page draws
    the library's player itself, as the Player tab does: `<conversation-player>` for the element's tabs (HTML, React
    19, Vue, Angular, Svelte), `<TranscriptPlayer>` for React's component tab, each given the log as a source (no URL,
    nothing fetched) and the options the code is written from. Nothing is compiled, evaluated or put into the page as
    markup. An option changed is a new player that resumes where the reader left the last one (`react-code.md`,
    decision 10), and the sidebar's transport ("Start here" included) drives it. Hand edits don't reach this preview;
    the Live preview link, still beside it, is for them.
11. **The element's attributes come from the generator.** `@conversationjs/element/code` exports
    `elementAttributes(options)`, the attributes its code writes for these options (name and value, as plain HTML
    writes them), which `elementCode()` now uses itself: the page sets exactly those on its player, so the preview
    and the code can't drift. React's component tab passes the same `CodeProps` to `TranscriptPlayer`; the hook form
    previews as `TranscriptPlayer` too (its code draws its own buttons beside a `Terminal`).
12. **The live form** previews with the dev server's sessions only (`npm run dev:sessions`), and otherwise says so
    and how, as before the split (`react-code.md`, decision 8).

## The link

`https://play.conversationjs.dev/` with, each only when it differs from the page's default:

| Parameter      | Values                                                                                                                            | Default             |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------- |
| `framework`    | `html`, `react`, `vue`, `angular`, `svelte`                                                                                       | `html`              |
| `with`         | `element`, `component` (React's way in)                                                                                           | `element`           |
| `form`         | `player`, `hook`, `live`                                                                                                          | `player`            |
| `load`         | `url`, `import`                                                                                                                   | `url`               |
| `cdn`          | `0`, `1`                                                                                                                          | `1`                 |
| `folder`       | text                                                                                                                              | conversations       |
| `name`         | an identifier, `^[A-Z][A-Za-z0-9_]*$`                                                                                             | by the form         |
| `session`      | text                                                                                                                              | none                |
| `title`        | text                                                                                                                              | none                |
| `rows`         | an integer, 4 to 60                                                                                                               | 18                  |
| `theme`        | `dark`, `light`                                                                                                                   | `dark`              |
| `dir`          | `ltr`, `rtl`, `auto`                                                                                                              | `ltr`               |
| `history`      | `animate`, `instant`, `1`, `3`                                                                                                    | by the form         |
| `speed`        | `0.5`, `1`, `2`, `4`                                                                                                              | `1`                 |
| `startAt`      | milliseconds, an integer ≥ 0                                                                                                      | 0                   |
| the checkboxes | `loop`, `chrome`, `scrollback`, `showTokens`, `expandable`, `autoPlay`, `showThinking`, `showRestart`, `showControls`: `0` or `1` | the props' defaults |

The same rules apply in both directions: the site writes only what differs, the app reads only what it knows. The
encoding (`options ↔ URLSearchParams`) lives in each repository with a test against this table; the table is the
contract. The app updates its own URL as the options change (`history.replaceState`), so its address is always a
link to what it shows.

## What moves, what goes

| From the site (`examples/react-demo/src/`)  | In the app           | On the site                 |
| ------------------------------------------- | -------------------- | --------------------------- |
| `react-code/runner.ts` (the `new Function`) | moved                | deleted                     |
| `react-code/CodePreview.tsx`                | moved                | deleted                     |
| `react-code/HtmlPreview.tsx`                | moved                | deleted                     |
| `react-code/pagePlayer.ts`                  | moved                | deleted                     |
| `react-code/bridge.ts`                      | moved                | deleted                     |
| `react-code/PreviewTransport.tsx`           | moved                | deleted                     |
| `react-code/CodeEditor.tsx`                 | copied               | stays                       |
| `CodePage.tsx`                              | copied, as `App.tsx` | stays, without the preview  |
| the code page's CSS                         | copied               | the preview's rules deleted |
| `test/runner`, `html-preview` tests         | moved                | deleted                     |
| `sucrase`                                   | the app's dependency | removed from the site       |

The site's static build and its checks are unchanged otherwise. After the split, `grep -rn "new Function\|eval("` over
the repository finds nothing.

## The app's repository

- Vite, React 19, TypeScript (strict, `noUncheckedIndexedAccess`), Prettier with this repository's settings.
- Vitest with jsdom, the tests moved from the site (the runner, both previews, the page) plus the link's encoding,
  axe on the page.
- CI on Node 24 and 26 (typecheck, test, build); a Pages workflow on every push to `main`.
- A README that says what the app is and, plainly, that it runs the code in its editor with `new Function` by design,
  why that is safe here (no code from the URL, no secrets on its origin), and where the library lives.
- An `AGENTS.md`, short: what it is, the commands, the link's contract and where it is defined (this document).

## Checks

- Here: `npm run typecheck`, `npm test`, `npm run build:static && npm run check:static-build && npm run
check:blog-build`; the code page's test checks the link (options in, no code) and axe; no `new Function` left.
- The app: its tests, then a browser check: the site's link opens the app with the same code, the preview plays, a
  hostile title in the URL is shown as text.

## Split into issues

1. **CVJ-100, the app:** the new repository with the page, the runner and both previews, the link's reader, tests, CI,
   the Pages workflow. Local until the user asks for the GitHub repository.
2. **CVJ-101, the site:** Get the code without the preview, the Live preview link, the Start at field, the tests.
3. **CVJ-103, found while building:** the generators' comment (below, "Built").
4. **CVJ-102, the docs:** this document's Built section, `react-code.md` and `web-component.md` say where the preview
   went, `ARCHITECTURE.md`, the site's README.

## Built

- **CVJ-100, the app** (`../conversationjs-live-code-preview`, on `main`, pushed 2026-12-08; the user named the GitHub
  repository `sdlctools-conversationjs-live-code-preview`): Vite 8, React 19,
  `@conversationjs/react` and `/element` `^0.1.5` from npm. `src/options.ts` holds the options, the code they make
  (the generators' choice between `reactCode` and `elementCode`, moved from the page) and the address both ways; the
  page keeps one options object and writes the address on every change (`history.replaceState`). The reader is
  stricter than the table first said: a `folder` must be a path (`[A-Za-z0-9._~@+/-]`), a `session` an id
  (`[A-Za-z0-9._-]`), a `title` free of control characters, and the session id read from a dropped log the same, or
  `session`. 43 tests: the moved runner and HTML preview tests, the contract (every parameter, both ways), hostile
  addresses (a title that tries to close strings, comments, scripts and templates in every framework; a folder with a
  line break), the page opened from a link, axe. Checked in Chrome on the build: hostile links show their text, open no
  dialog, log no error.
- **CVJ-103, the generators' comment:** the hostile tests found that `reactCode()` and `elementCode()` wrote the log
  path into their note comment as it was (`// public/… on your site`, `<!-- … -->`), while quoting it everywhere else.
  A line break ended a `//` comment and made the rest code; a `-->` or `</script>` ended the markup comment or the
  script around it. `commentText()` in core's `code-layout` (beside `jsString()`) writes a line break as its escape
  and breaks the closers apart; both generators use it. Normal paths are unchanged. The app's reader closes the same
  door from its side, so it doesn't wait for the release.
- **CVJ-101, the site:** `src/react-code/` is gone but the editor, now `src/code/CodeEditor.tsx` (no read-only mode:
  nothing needs it), beside `src/code/liveLink.ts`. The Live preview link sits where the preview was, opening a new tab;
  Start at (seconds) is under What to show. `sucrase` left the site's dependencies. The page's description says
  "a link to a live preview that runs it". `git grep "new Function"` finds only the docs.
- **CVJ-104, the site's preview from the options** (decisions 10 to 12): `src/code/OptionsPreview.tsx` makes
  `<conversation-player>` with `document.createElement`, sets `elementAttributes()` on it (without `src`) and the log
  as its `source`, or renders `TranscriptPlayer` with the props; a change of the options is a new player, keyed by
  them. `bridge.ts` and `PreviewTransport.tsx` came back from before CVJ-101, unchanged, and the Start at field went.
  `elementAttributes()` is new in `@conversationjs/element/code` (next release), and `elementCode()` builds on the same
  list; a test holds the two equal over every generator case. The page's tests check the preview plays the page's log
  with nothing else fetched, has exactly the code's attributes, and resumes after an option change.
  The page's order (the user, 2026-12-08): the framework, React's way in, the code with its install and log notes,
  then the player, then the Live preview link.
- **CVJ-102, the docs:** the earlier designs (`react-code.md`, `web-component.md`, `react-element.md`) say at the top
  where the preview went and keep their history; `ARCHITECTURE.md`, `DESIGN.md` (the subdomain), the element's README,
  the how-to and the site's README follow the split.

### Deployed (2026-12-08)

- The app is live at <https://play.conversationjs.dev>, from `sdlctools/sdlctools-conversationjs-live-code-preview`
  (Pages from GitHub Actions, custom domain set, HTTPS enforced; Cloudflare CNAME `play` → `sdlctools.github.io`, DNS
  only, by the user). Checked in Chrome there: the options from a link, hostile links shown as text.
- The Pages custom domain didn't save from the settings page the first time; it was set through the API
  (`PUT /repos/…/pages` with `cname`), after which GitHub issued the certificate in a few minutes.
- The site's Live preview link works as soon as the site is released.
