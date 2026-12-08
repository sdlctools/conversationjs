# Design

## The pipeline

```
  JSONL text ──► TranscriptParser ──► events ──► Player ──► Frame ──► renderer
  (any chunks)    (records → events)   (normalised)  (phases on a clock)   (Terminal, or yours)
       ▲
  a source: fromText / fromUrl / fromFile / fromFileHandle / fromEventSource ◄── Node tail server
```

### 1. Records → events (`parser.ts`)

A Claude Code log is append-only JSONL, and the parser takes it in arbitrary chunks (a line may arrive in two pieces).
What the real logs taught us:

- An assistant message is logged **one content block per line**, all sharing `message.id`. Each block becomes its own
  event, and a message's `usage.output_tokens` is counted once.
- A tool's result arrives later, on a `user` record with a `tool_result`, plus Claude Code's structured `toolUseResult`
  (a patch, a line count, stdout). It is **attached to the tool's event**, which is reported as updated, not added.
- A turn ends at `system/turn_duration`, or after an `end_turn` message once something else is logged, or at the next
  prompt or the end of the log. Older logs don't have `turn_duration`.
- Harness noise is dropped: `isMeta`, `<system-reminder>`, `<task-notification>`, hook output, sidechains, duplicate
  uuids. Slash commands (with their output), `! bash` input, interruptions, compaction and API errors become events.
- `<pasted_content …>` collapses to `[Pasted text #1 +13 lines]`, as Claude Code shows it. The closing tag carries the
  id too.

It was checked against 705 real local logs (77,601 events). There were no exceptions and no unparsed lines, and every
tool call found its result.

### 2. Events → phases → frames (`player.ts`)

Each event becomes a few **phases** with lengths in ms:

| Event           | Phases                                                             |
| --------------- | ------------------------------------------------------------------ |
| prompt          | `type` (per character, capped) → `think`                           |
| text / thinking | `stream` (per character, capped) → `settle`                        |
| tool            | `run` (blinking; **blocks until the result is logged**) → `settle` |
| turn-end        | `commit` → `rest`                                                  |
| others          | `commit` → `settle`                                                |

`advance(dt)` moves a cursor through the phases. A finished phase **commits** its lines to an append-only transcript.
`frame()` is the committed lines plus whatever the current phase is drawing. Phases are appended as records arrive, so
the same code replays a finished log or follows a live one:

- **Blocking:** a `run` phase whose tool has no result yet holds the cursor, and the bullet keeps blinking.
- **Waiting:** at the head of the log, the spinner keeps going and the counter runs in real time from the newest
  record.
- **Catching up:** if the unplayed backlog exceeds `maxLag`, the rate scales by `backlog / maxLag`. A long history then
  drains in roughly `maxLag · ln(backlog / maxLag)` instead of replaying in full.
- **History:** records written with `{ history: true }` can be shown at once or only partly animated.

The counter interpolates between events' real timestamps across all of an event's phases, so "(47s · ↓ 1.2k tokens)"
reflects what the session really took. The finished line uses `turn_duration`. Blinking, the spinner glyph and the
waiting counter run on wall time, so they look the same at any speed. Verbs are picked by hashing the turn's first event
id, so a replay is deterministic.

`frame.key` changes only when something visible changes, so the React hook re-renders at most at the spinner's 8 fps
while working and almost never while waiting.

### 3. Drawing (`@conversationjs/react`)

`Terminal` follows agent-log-gif's layout model. A transcript, bottom-aligned with older lines leaving at the top (or
scrollable), sits above a pinned foot: the status line, a gap, then the prompt box. The prompt never moves. Without
scrollback only the last `rows` lines are in the DOM. Settled lines are memoised, since their objects never change.

## Stats (`stats.ts`, `pricing.ts`)

A `StatsTracker` has a parser of its own, whose `onRecord` hook gives it every record (sub-agents' included) together
with the events that record produced, in order. So each request lands in the right turn however the text was chunked.
Usage is aggregated incrementally. A message repeated across lines replaces what its earlier copy counted. Each request
keeps running totals, so `at(ts)` is a binary search. `snapshot()` is built once per change.

Two findings from real logs shaped it:

- **stream-json usage is a start-of-message snapshot.** Across 167 jira-sdlc runs no message's usage ever changes
  between its events, and their output sums to 1.6% of what the runs' `result` records report. Input, cache and
  context figures are complete. A stream's cost therefore comes from its `result` totals once they arrive. (jira-sdlc's
  `core/run_costs.read_usage` reads the same per-message usage, so its `tokens_cost` undercounts output.)
- **Unsplit cache writes are 1-hour writes.** Older logs give `cache_creation_input_tokens` without the TTL split.
  Claude Code prices those at the 1-hour rate (the TTL it requests), and so does this module by default
  (`unsplitCacheWrites`).

## Live sources

| Where the log is                     | How to follow it                                                                                                                                                                            |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Local disk, Chromium                 | `fromFileHandle(handle)`: polls `getFile()` and reads only the new bytes                                                                                                                    |
| Local disk, any browser              | `@conversationjs/server` (`conversationsVitePlugin`, `createConversationServer`, `npx conversationjs serve`) + `TranscriptClient` or `fromEventSource`: see `docs/design/live-streaming.md` |
| Any HTTP server that honours `Range` | `fromUrl(url, { follow: true })`                                                                                                                                                            |

**Reading someone's sessions is always an explicit act.** The Vite plugin is off unless opted in
(`CONVERSATIONJS_SESSIONS=1`, or `enabled: true` in code), so a config committed to a shared repository exposes nobody's
sessions by merely running `vite`. The example app opts in only under `npm run dev:sessions` (Vite's `--mode
sessions`). With plain `npm run dev` it makes no request for sessions at all, and its sidebar says how to turn them on.
`createConversationServer`, `serve` and `npx conversationjs serve` are explicit by nature: you call them.

The server (CVJ-23) shares one tail per log among all its readers and sends whole lines only, so offsets are
line-aligned and UTF-8 is never split. Every message carries a resume token (offset and the file's generation), so a
reconnect gets only what it missed. It answers only this machine's requests and pages (Host and Origin checks), and
never sends file paths. The architecture, and why, is in `docs/design/live-streaming.md`.

## Packaging

- npm workspaces: `packages/core`, `packages/react`, `examples/react-demo`. One version for both packages for now.
- **ESM only** (`"type": "module"`), with `.d.ts`, built with **tsdown**. A dual CJS build isn't worth the dual
  package hazard now that Node can `require()` ESM (the packages need Node ≥ 24).
- `exports`: `@conversationjs/core` (browser-safe), `@conversationjs/server` (Node only; was `core/node` until
  CVJ-23),
  `@conversationjs/react`, `@conversationjs/react/styles.css`.
- `@conversationjs/react` has `react >= 18` as a peer and `@conversationjs/core` as a dependency, which it re-exports.
  Its bundle starts with `'use client'`.
- `sideEffects: false` (core) and `["**/*.css"]` (react).
- `npm run check:packages` = build + `publint` + `attw --profile esm-only`. Both packages pass. For react,
  `./styles.css` is excluded from the types check because a CSS file has no types.
- The example app develops against the sources (Vite aliases). `npm run dev:dist -w @conversationjs/example-react`
  runs it against the built packages, as a consumer would.

## Publishing

Settled: the npm scope is `@conversationjs` (the org exists), and the code lives at
[github.com/sdlctools/conversationjs](https://github.com/sdlctools/conversationjs). `repository`, `homepage` and `bugs`
are set in every package. CI (`.github/workflows/ci.yml`) runs the typecheck, the tests, the package checks and the
example build on Node 24 and 26 (the supported LTS lines), and runs the built packages on each. The packages' `engines`
and development (`.nvmrc`) both need Node ≥ 24 (decided 2026-11-29: Node 20 is past end of life, and nothing was
published yet).

All six packages share one version and are released together; their dependencies (and peers) on each other name that
exact version. **A release is a version bump merged into `main`:**

1. **Actions → Cut release** (patch by default, minor or major) branches `release/v<version>` from `development`,
   bumps the six packages with `scripts/bump-version.mjs` (their versions, their dependencies and peers on each other,
   the lockfile's lines, and on a new release line every `@X.Y` pin), and opens a draft PR into `main`. Check the
   release there (fixes go into the branch by PR), mark the PR ready, which runs CI, and merge it
   ([`docs/design/cut-release.md`](design/cut-release.md)). By hand: `node scripts/bump-version.mjs patch` on a branch.
2. The push to `main` runs `.github/workflows/release.yml`: the checks, then `scripts/release.mjs`, which publishes, in
   dependency order (core, export, element, react, server, redact), each package whose version isn't on npm yet, then
   tags `v<version>` and creates the GitHub release with generated notes. A merge that doesn't bump the version
   publishes nothing.
3. After a release, `release.yml` opens the PR `main` → `development` (merge it with a merge commit) and deletes the
   release branch.

Publishing uses npm's **trusted publishing**: npm trusts that workflow file, in the GitHub environment `npm`, for each
package (`npm trust github <package> --repo sdlctools/conversationjs --file release.yml --env npm --allow-publish`), so
the repository holds no npm token, and each version carries provenance (it links to the commit and the run that built
it). A run started by hand (Actions → Release → Run workflow) is a dry run unless it's on `main`.
`node scripts/release.mjs --dry-run` does the same locally.

npm trusts only packages that already exist, so a new package's first version is published by hand
(`npm publish -w <package>`, with your second factor), then trusted.

Every package carries `publishConfig.access: public`, which a scoped package needs. Before a release that changes how
the packages are built or loaded, try the tarballs in a new app outside the repository (`npm pack -w <package>`, then
`npm install` the `.tgz` files): the example app aliases the sources and sets its own Vite options, so it can hide what
a user would hit. That is how the first release found that Vite needs `worker: { format: 'es' }` once the export
package is installed.

The first releases, 2026-12-04: **0.1.0** by hand (npm took a minute or two to list it, during which it refused a
second upload of the same version as "previously published", which read as a failure), then **0.1.1**, the same code,
by hand again, before trusting the workflow. Wait a few minutes before concluding a publish failed.

Still open:

1. **Changesets**, if releases become frequent: changelogs and the version bump from the PRs themselves.
2. **Name and trademark.** The packages describe themselves as replaying _Claude Code_ logs, which is fine, but don't
   put "Claude" in a package name without checking Anthropic's brand guidelines.

## The site

[conversationjs.dev](https://conversationjs.dev) is the example app, deployed to GitHub Pages by
`.github/workflows/pages.yml` on every push to `main`: `npm run build`, then `npm run build:static` (against the built
packages, as a user would get them), then `npm run check:static-build` and `npm run check:blog-build`. CI builds and
checks it the same way on every pull request. A production build never reads sessions (`npm run dev:sessions` is the
dev server's).

- **The shell** (CVJ-66): MUI with the boilerplate's design-system theme in the site's colours
  (`src/design-system/themes/conversationjs.ts`), react-router with a path per page: Player `/`, Export GIF `/export`,
  Get the code `/code`, Blog `/blog/*`, Publish a skill `/publish-a-skill`. The old `#export`, `#code`, `#react`
  redirect. The menu under the name holds the actions; Blog is a link in the top right corner, left of the light/dark
  switch. Dark by default; the header's switch is the Player's "Light theme" too.
- **The blog** (CVJ-67 to CVJ-69), ported from the boilerplate (`~/projects/react-mui-app-boilerplate-2026`): articles
  are MDX files under `examples/react-demo/src/views/blog/articles/`, checked when the site is built
  (`plugins/blogArticles.ts`), each its own chunk, drafts left out; an index as a list or cards, an article page with
  an outline, embeds (`Conversation` plays a session). `articles/app-pages/` holds pages at their own addresses
  (Publish a skill). How to write one: the blog's own guides, `/blog/writing-an-article/guide` and `agent-guide`, a draft folder, so
  on the dev server only.
  English only for now, the file format ready for translations. The design: `docs/design/blog.md`.
- **For agents** (CVJ-73 to CVJ-75): `/for-agents`, recipes for coding agents whose user asks for something
  conversationjs does, written once (`articles/app-pages/for-agents.mdx`) and also built as `/for-agents.md`, the
  conversationjs skill (`/skills/conversationjs/SKILL.md`, installed with `npx skills add conversationjs.dev` through
  `/.well-known/agent-skills/index.json`) and `/llms.txt` (`plugins/agentFiles.ts`). Agents working
  on the repository read `AGENTS.md`. The design: `docs/design/for-agents.md`.
- **Static pages** (CVJ-70): `npm run build:static` renders every page of `src/staticPages.ts` in Node into
  `dist/<path>/index.html` with its own title, description, canonical, Open Graph tags and share image
  (`VITE_SITE_URL=https://conversationjs.dev`), so link previews and search engines see each page; `404.html` is the
  app's template for any other address, plus `sitemap.xml`, `robots.txt` and `.nojekyll` (`DEPLOY_TARGET=gh`). The
  browser then replaces the page with the app. Anything a page renders must be server-safe: no `window`,
  `localStorage` or `matchMedia` during render, and every `useSyncExternalStore` with a server snapshot.
- **The domain** is the repository's Pages setting (Settings → Pages → Custom domain); a site deployed by Actions
  ignores a `CNAME` file. Its DNS (Cloudflare) must point the apex at GitHub Pages (A `185.199.108.153` to
  `.111.153`, AAAA `2606:50c0:8000::153` to `8003::153`) and `www` at `sdlctools.github.io`, unproxied (DNS only), so
  GitHub can issue the HTTPS certificate. `.dev` is HTTPS-only in every browser (HSTS preload): the site answers once that certificate
  exists.
- **Verify the domain** for the `sdlctools` organisation (organisation Settings → Pages → Add a domain: a TXT record),
  so no other GitHub Pages site can claim it.
- **The live code preview** (Get the code's running preview, [`design/live-code-preview.md`](design/live-code-preview.md))
  is its own repository, `sdlctools/sdlctools-conversationjs-live-code-preview`, deployed by its own Pages workflow at
  `play.conversationjs.dev`: a CNAME record `play` → `sdlctools.github.io` (DNS only), and that repository's Pages
  custom domain.
- **A static host answers an unknown path with 404,** where Vite's dev server answers with the app's HTML. That is how
  the site found the code page's preview fetching its log's placeholder path before reading the page's own.

## Ideas not built yet

- A **web component** (`<claude-transcript src="…">`) or a vanilla `mount(element, source)`, for pages without React,
  plus an IIFE build for a `<script>` tag.
- Virtualised scrollback for very long sessions (it currently keeps at most `maxScrollback` lines in the DOM).
- Codex CLI logs. agent-log-gif reads them too; it would be a second parser emitting the same events.
- Sub-agent sidechains, shown nested under their `Task` call.
