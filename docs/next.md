# Where the work stands, and what comes next

Handoff written 2026-11-29, rewritten 2026-11-30 after the user merged the GIF export (CVJ-37) into `development` as
PR #7. Read [`ARCHITECTURE.md`](../ARCHITECTURE.md) first (how everything fits), then the designs in
[`docs/design/`](design/) (`live-streaming.md`, `redaction.md`, `export.md`) and
[`docs/guides/arabic.md`](guides/arabic.md), then this file. Work is tracked in Jira, project **CVJ**
(coolapp-dev.atlassian.net). To resume: **"Read docs/next.md and continue."**

## Where we stopped

conversationjs is five packages, `@conversationjs/core`, `/react`, `/server`, `/redact` and `/export`, plus the
example app. It replays and live-streams Claude Code session logs as a terminal in the browser, redacts a log before
it's shared, and **exports a session as an animated GIF** in the browser or on the command line.

- **GIF export (CVJ-37) is done:** merged as PR #7 (`19be669`, 2026-11-30), CI green on Node 24 and 26; CVJ-37 and
  CVJ-39 to CVJ-45 are Done in Jira. Design, decisions 1–9, four trials and what building found:
  [`docs/design/export.md`](design/export.md). A draft article for publishing: `docs/articles/gif-export.md`.
- **Nothing is in progress.** The user hasn't chosen the next piece of work: ask before starting one (see "Open
  decisions").

**Don't commit anything under `examples/private/`** (ignored by its own `.gitignore`): the user's real conversation
log `e01fbb94-….jsonl` (it holds a Claude Code session credential, a `peerToken`; the redactor masks it), the trials'
GIFs, scripts and runbooks (`gif-export-trial{,-2,-3,-4}/`, `cvj45-parity/`).

## How we work (agreed with the user)

- **Commits:** "Every logical change you commit without asking me." (2026-11-29). One commit per logical change,
  attribution `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Pushing:** only when the user asks; no standing permission. (The pushes of 2026-11-30 were for PR #7, at the
  user's request: "finalize it, like open PR into development".)
- **Branches:** a feature is `feature/CVJ-<n>-<slug>` from `development`, pushed and PR'd into `development`
  (`gh pr create --base development`) when the user approves. An epic's parts branch from the epic branch and merge
  into it (`--no-ff`). The user merges PRs; never merge one, never commit to `main` or straight to `development`.
- **CVJ-37's permission has ended:** "You can implement each issue, commit, then merge it into a big branch. Will do
  my checks when everything is done." (2026-11-30) covered CVJ-37's sub-tasks only; the next epic asks again.
- **Jira:** every piece of work is a `CVJ-n` issue; "Split it into sub-features, so each one will go as a separate
  issue." In Progress when its branch starts, In Review when built, Done when merged. `KANBAN.jsonl` is history only.
- **Consent:** "I need to explicitly give consents to read my conversations" (2026-11-29). Never run the server
  against the real `~/.claude/projects`; never read `~/.claude/sessions/`. The user's folder
  `…/github-web-viewer/data/conversations` was given for the CVJ-37 trials only; ask before using it again.
- **Planning:** "Less hacks/workarounds, more long term architectural solutions." Design first, open questions to the
  user before building; trials when a choice needs data.
- **Arabic matters to the user:** "If we can to care about Arabic, I'd like to." (2026-11-30). Keep
  `docs/guides/arabic.md` current when touching text layout.

## Git state (checked 2026-11-30)

- `origin/development` at `19be669` (PR #7's merge); local `development` is two commits ahead (this handoff), not
  pushed. No stash, one worktree.
- This handoff is committed on `development` itself, at the user's request (2026-11-30: "just switch to development
  and replace the next with the right one"); local, not pushed yet.
- `feature/CVJ-37-gif-export` is fully merged but still exists, locally and on GitHub: deleting it was refused by the
  permission check. If the user wants it gone:
  `git branch -d feature/CVJ-37-gif-export && git push origin --delete feature/CVJ-37-gif-export`.
- Checks on `development` (2026-11-30, by exit code): `npm run typecheck` 0, `npm test` 0 (200 tests). The same day:
  `npm run check:packages`, `npm run build:example` and the five `npm pack --dry-run` exited 0.

## Open decisions (waiting on the user)

1. **What next?** CVJ-36 (redaction's optional layers), CVJ-6 (publish 0.1.0, now five packages), or another card.
   Recommended, not yet agreed: CVJ-36 first; its `--home` hides home directories, which the trials found in nearly
   every frame of a GIF.
2. **The working verbs:** the user found a list of Claude Code's verbs, to compare with ours (58 working, 8 done) and
   adopt as the default. Not blocking.
3. **Publishing the article** `docs/articles/gif-export.md`: "we will going to publish it once we finalizing this
   solution". It's built now: where and when? (It still says "draft, to be published after review".)
4. **A redacted copy of the user's log as a committed example:** "I would, but after we see how it goes" (redaction
   design, decision 5).
5. **The merged branch** `feature/CVJ-37-gif-export`: delete it (above), or keep it?

## Done (details in `ARCHITECTURE.md`, the designs and git log)

- **core, react, server:** parsing, playback, stats and prices, live streaming (PR #3), the `Terminal` (now with
  `dir: 'ltr' | 'rtl' | 'auto'`), themes as data (`THEMES`).
- **redact** (CVJ-35, PR #4): secrets masked as `[redacted: <rule> N]`, the `conversationjs-redact` command.
- **export** (CVJ-37, PR #7): the layout (graphemes, widths, bidi, `dir`, Arabic words shaped by HarfBuzz), the glyph
  atlas (default, the same bytes everywhere) and canvas renderers, the GIF encoder (changed rectangles, parallel
  segments), `exportGif()` in Web Workers, `useGifExport()`, `conversationjs-export`, the example app's Export GIF
  page with a live terminal preview.

## To do, in order (once the user picks)

1. **CVJ-36, redaction's optional layers** (`docs/design/redaction.md`, "Optional layers"), all off by default:
   `--emails` and `--home`; `--viewable-only` (only the fields the player reads, with a parity test);
   `--drop images,thinking,tool-results,tool-inputs`. Branch `feature/CVJ-36-redact-layers` from `development`.
2. **Export follow-ups** (not in Jira yet; from the design's known limits): subset the bundled fonts (the package is
   1.2 MB packed); kashida to close Arabic word gaps; the cursor of an Arabic prompt at the left; bold Arabic; video
   (MP4/WebM) for whole sessions; the user's verb list as the default.
3. **Small fix:** `packages/server/tsdown.config.ts` uses the deprecated `external`; move it to `deps.neverBundle`.
4. The backlog in Jira: P1 CVJ-6; P2 CVJ-7, CVJ-8, CVJ-9, CVJ-10, CVJ-18, CVJ-26, CVJ-28; P3 CVJ-11 to CVJ-14,
   CVJ-19, CVJ-25, CVJ-27, CVJ-30.

## Environment and gotchas

- Node ≥ 24. `npm install` at the root; `npm run build` before anything that imports `packages/*/dist`. The root build
  order is core → export → react → server → redact (react's types import export).
- **Jira access:** the installed jira-sdlc plugin (0.9.4) doesn't read credential profiles, and
  `.jst/jira-sdlc-tools.local.env` has no role credentials. What works: load
  `~/.config/jira-sdlc/profiles/sdlctools.env` in a subshell and call the REST API through the gateway
  (`https://api.atlassian.com/ex/jira/<cloudId>/rest/api/3`, the cloud id from
  `https://coolapp-dev.atlassian.net/_edge/tenant_info`), Basic auth with the assigner pair. Never print the values.
  Transitions: 11 To Do, 21 In Progress, 2 In Review, 31 Done.
- **Chrome checks** use the Claude in Chrome extension; the user has to connect it. Don't click anything that opens a
  native file dialog (the export page's terminal, Ctrl+O): it blocks the browser session; dispatch drops from a script.
- **Vite:** keep `@conversationjs/export` and `harfbuzzjs` in `optimizeDeps.exclude` (fonts, worker, WebAssembly are
  found next to their files). The first page load can stall while Vite optimizes dependencies: reload once. Import
  harfbuzzjs dynamically in a Worker; a static import never finished.
- **Measure timings with nothing else running.** The first trial timings ran beside other renders and overstated the
  atlas (4.6×; clean, 2.6×). **Test text with real segmentation:** a trial check that split by code point missed that
  `Intl.Segmenter` attaches a ZWNJ to the cluster before it.
- Stop servers with `kill $(lsof -t -i:<port>)`, not `pkill -f <pattern>`: the pattern matched the calling shell and
  killed it.
- **Read vitest by exit code;** a run can print "passed" and exit 1. Prettier reformats edited files (re-read before
  exact edits); `ci.yml` is indented 2, the repo's Prettier 4.
- In jsdom tests `import.meta.url` isn't a file URL: use `resolve(__dirname, …)`. Tests alias `@conversationjs/core`
  and `/export` to their sources (`vitest.config.ts`).
- **Live streaming without real sessions:** `node scripts/simulate-session.mjs --dir /tmp/cvj-projects --speed 0.5`
  with `CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects npm run dev:sessions`.
- **Session-only, in `/tmp`, nothing needed from them** (gone at the next reboot): `/tmp/cvj-jira` (the Jira helper
  script; it reads the profile, holds no secret), `/tmp/trial2-logs` (redacted copies of the user's conversations for
  the trials; `examples/private/gif-export-trial-2/scripts/prepare-logs.sh` remakes them), `/tmp/t3`, `/tmp/trial*`,
  `/tmp/cvj42`, `/tmp/mmd-check` (mermaid, to parse the docs' diagrams). No servers are running.
- **For the user's other project:** jira-sdlc-web's `core/run_costs.read_usage` undercounts output tokens (reported
  2026-11-29; whether it was filed there is not known).
