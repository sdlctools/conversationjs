# Where the work stands, and what comes next

Handoff written 2026-11-29, last updated 2026-11-30, when CVJ-37 (GIF export) was built: every sub-task merged into
`feature/CVJ-37-gif-export`, waiting for the user's review. Read [`ARCHITECTURE.md`](../ARCHITECTURE.md) first (how everything fits), then the designs in
[`docs/design/`](design/) (`live-streaming.md`, `redaction.md`, `export.md`), then this file. Work is tracked in Jira, project **CVJ** (coolapp-dev.atlassian.net), from 2026-11-29 on; [`KANBAN.jsonl`](../KANBAN.jsonl) is the old board, kept as history. To resume: **"Read docs/next.md and continue."**

## Where we stopped

conversationjs is four packages: `@conversationjs/core`, `/react`, `/server` and `/redact`, plus the example app. It
replays and **live-streams** Claude Code session logs as a terminal in the browser, with stats, and **redacts** a log
before it's shared.

- **Live streaming** (the epic: CVJ-23, CVJ-24, CVJ-31 to CVJ-34) is in `development`, merged by the user as PR #3
  (`2ebb245`). Node 24 is the minimum everywhere; CI runs 24 and 26.
- **Redaction (CVJ-29)** has an agreed design, [`docs/design/redaction.md`](design/redaction.md). It's a standalone
  tool, a pipeline step before uploading a log, not part of the server. By default it masks only secrets.
    - **CVJ-35 is done:** the package `@conversationjs/redact`, its secret rules, `--mask` and `--mask-file`, and the
      `conversationjs-redact` command.
    - Merged into `development` as PR #4 (`f4a9f8c`).
    - CVJ-36 (the optional layers) is not started: see "Not done yet".
- **GIF export (CVJ-37)** is built on `feature/CVJ-37-gif-export` (from `development`, local, not pushed): all seven
  sub-tasks merged (In Review in Jira; CVJ-37 itself In Progress until the user's review). Its
  design is agreed: [`docs/design/export.md`](design/export.md) (decisions 1–9, four trials), with
  [`docs/guides/arabic.md`](guides/arabic.md) and a draft article for publishing, `docs/articles/gif-export.md`.
    - Two versions from one package, `@conversationjs/export`: the browser (Web Workers) and the command
      `conversationjs-export`; two renderers, the glyph atlas by default and the canvas as an option; Unicode, bidi,
      `dir: 'ltr' | 'rtl' | 'auto'`, Arabic shaped by HarfBuzz; the last 30 turns by default.
    - Sub-tasks in Jira, in building order: CVJ-39 (themes as data in core), CVJ-40 (layout and renderers), CVJ-45
      (the Terminal's `dir` prop), CVJ-41 (frames and encoder), CVJ-42 (command line), CVJ-43 (browser), CVJ-44 (the
      example page).
    - **How the user wants it built** (2026-11-30): "You can implement each issue, commit, then merge it into a big
      branch. Will do my checks when everything is done." Each sub-task on `feature/CVJ-n-<slug>` from
      `feature/CVJ-37-gif-export`, merged back (`--no-ff`) when done and checked, with no approval step; the user
      reviews the whole epic at the end. Pushing is still not covered.
    - The trials' scripts, runbooks and results are in `examples/private/gif-export-trial{,-2,-3,-4}/` (gitignored).

**Don't commit `examples/private/e01fbb94-5584-4e4b-bd41-893f5954f22c.jsonl`** (gitignored: `examples/private/` holds the user's private files, ignored by its own `.gitignore`). The user put it there
(2026-11-29) as material for CVJ-29 ("reducting existing conversation", confirmed as redaction). It's a real
conversation log, so the consent rule below applies. The user has given it for that feature; don't read it for
anything else. **It holds a credential:** the contents of a Claude Code `~/.claude/sessions/*.key` file (a
`peerToken`), twice, which an earlier session read. The redactor masks it; the user was told 2026-11-29.

## How we work (agreed with the user)

- **Commits:** "Every logical change you commit without asking me." (2026-11-29). One commit per logical change.
  Message attribution: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Pushing:** only when the user asks. Each push so far was asked for; no standing permission.
- **Branches** (2026-11-29):
    - A standalone feature: `feature/<slug>` from `development` (with its card id, as in `feature/CVJ-29-redaction`).
      Once approved, push it and open a PR into `development` (`gh pr create --base development`).
    - Part of an epic: "create branch for each feature like feature/CVJ-X-slug then when approved merge into
      feature/live-streaming" (the live-streaming epic, now merged). Merge with `--no-ff`, mark the card done, delete
      the branch. The epic then goes into `development` as one PR.
    - The user merges PRs into `development` themselves (PRs #1, #2 and #3). Never merge a PR; never commit to `main`.
- **Board: Jira, project CVJ** (the jira-sdlc skills, `.jst/`). Each piece of work is a Jira issue `CVJ-n`; new issues
  start at CVJ-38. `KANBAN.jsonl` is retired: CVJ-1 to CVJ-37 were imported into Jira on 2026-11-29 with the same
  numbers, statuses and links. Never add or edit a card there; read it only as history. (Was: in-progress when its
  branch starts, review when built, done when merged.) "Split it into sub-features, so each one will go as a separate issue."
- **Consent:** "I need to explicitly give consents to read my conversations" (2026-11-29). **Never run the server
  against the real `~/.claude/projects`** (`npm run dev:sessions` without `CONVERSATIONJS_PROJECTS_DIR`). Use the
  simulator (below). Never read `~/.claude/sessions/` (Claude Code's process registry; its `.key` files hold a
  credential).
- **Planning:** "Less hacks/workarounds, more long term architectural solutions." Design first for big features (as in
  `docs/design/live-streaming.md`), with open questions put to the user before building.

## Git state (checked 2026-11-30)

- **On GitHub** (`sdlctools/conversationjs`, private): `development` at `47515d1` (PRs #1 to #6 merged).
- **Local:** `feature/CVJ-37-gif-export` (16 commits ahead of `development`: design, trials' write-ups, article,
  guide; not pushed), `development`, `main`. No stash, one worktree.
- **Uncommitted:** nothing. The user's private files (their log, the CVJ-37 trial's GIFs and scripts) are in `examples/private/`, ignored by its own `.gitignore`.
- **Checks** on `feature/CVJ-29-redaction` (2026-11-29, by exit code): `npm run typecheck`, `npm test` (147 tests),
  `npm run check:packages` (now four packages), `npm run build:example` and the four `npm pack --dry-run` all 0.

## Open decisions (waiting on the user)

- **The working verbs:** the user found a list of Claude Code's verbs, to compare with ours and adopt as the default
  (open question in `docs/design/export.md`). Not blocking.
- **A redacted copy of the user's log as a committed example:** "I would, but after we see how it goes" (decision 5
  in the redaction design). Ask once the user has tried the tool.

Settled 2026-11-29: CVJ-29 first; the LICENSE holder is the user's real name (CVJ-5, done; this unblocks publishing,
CVJ-6); CVJ-30 kept (optional P3); CVJ-22 done; Node 24 as the minimum (CVJ-34); redaction is a standalone tool that
masks only secrets by default, with markers, not fakes.

## Done (details in `ARCHITECTURE.md` and git log)

- **core:** parser (classifyUserRecord, turn ends incl. headless runs, sub-agent linking), player (blocking, lag, history
  modes, token counter, playbackTs), presenters (short by default, `expand()`), stats and pricing (checked against
  Claude Code's own cost on 873 real logs), sources, scripted sessions with sub-agents (`scriptToLogs`), protocol v1,
  `TranscriptClient`.
- **react:** `useTranscriptPlayer`, `Terminal` (terminal-like scrolling, click/Ctrl+O expansion, token counter),
  `TranscriptPlayer`, `useConversationStats`, `useTranscriptClient` / `useLiveSessions` / `useLiveSession`.
- **server:** ClaudeHome, session state from the logs (working / waiting / idle), Catalog, shared tails, turn index
  (`from: { turns: -N }`), flow control (`lagged`), compression, sub-agents, WebSocket/SSE/HTTP with Host and Origin
  checks, CLI, opt-in Vite plugin.
- **redact** (CVJ-35): known-format and context secret rules with false-alarm filters (placeholders, numbers, paths,
  code, counts of model tokens), custom patterns, numbered markers, byte-for-byte pass-through of unchanged lines, the
  `conversationjs-redact` command with a per-rule summary. On the user's 16.7 MB log: 0.41 s, one real credential
  masked, no false alarms, the player's output unchanged.
- **Docs:** README, package READMEs, `docs/DESIGN.md`, `docs/design/live-streaming.md`, `docs/design/redaction.md`,
  `ARCHITECTURE.md`.

## Not done yet, in order

1. **CVJ-37, GIF export:** built. Next: the user's review of `feature/CVJ-37-gif-export` (what building found is in
   `docs/design/export.md`, "Built"); then, when they ask, push it and open a PR into `development`; Jira to Done
   when merged. Open: the user's verb list.
2. **CVJ-36, redaction's optional layers** (designed in `docs/design/redaction.md`, "Optional layers"), all off by
   default:
    - `--emails` and `--home`;
    - `--viewable-only`: keep only the record types and fields the parser and presenters read, from one table, with a
      parity test (the player's output from a redacted log equals the original's). The survey's findings for it are in
      the design: account ids, file backups, raw API requests;
    - `--drop images,thinking,tool-results,tool-inputs`, each leaving a visible marker.

    Build it on a new `feature/CVJ-36-redact-layers` from `development`, then PR it. (`--home` matters for GIFs: the
    trials found home directories in nearly every frame.)

3. **A redacted example** of the user's log, if they want one (see "Open decisions").
4. **Small fix:** `packages/server/tsdown.config.ts` uses `external`, which tsdown now flags as deprecated. Move it to
   `deps.neverBundle`. It's only a warning; CVJ-35 avoided it in the redact package.
5. Then the rest of the backlog (in Jira, project CVJ; priorities from the old board):
    - P1: CVJ-6 (publish 0.1.0, now unblocked by CVJ-5);
    - P2: CVJ-7, CVJ-8, CVJ-9, CVJ-10, CVJ-18, CVJ-26, CVJ-28;
    - P3: CVJ-11 to CVJ-14, CVJ-19, CVJ-25, CVJ-27, CVJ-30.

## Environment and gotchas

- Node 24 here; Node ≥ 24 is the minimum for development and for the packages (CVJ-34). `npm install` at the root; `npm run build`
  before scripts that import `packages/*/dist`.
- **Prettier and YAML:** the repo's `.prettierrc` has `tabWidth: 4`, but `ci.yml` is indented 2. Format it with
  `npx prettier --tab-width 2`, or not at all.
- **Read vitest by exit code.** A run can print "108 passed" and still exit 1 on an unhandled error. That's how CVJ-32
  slipped through CVJ-24.
- **Vite serves stale code** after files are changed by scripts (seen twice): restart the dev server, and check with
  `curl …/@fs/<path> | grep <new identifier>`.
- **Prettier reformats edited files**, so later exact-text edits fail: re-read before editing, or edit after
  formatting. Watch it re-indent fenced blocks inside Markdown list items (a Mermaid diagram was moved to top level
  for this).
- tsdown emits `.mjs` for the Node platform: the server's and redact's configs set `fixedExtension: false`.
- In jsdom tests `import.meta.url` isn't a file URL: use `resolve(__dirname, …)`. Tests alias `@conversationjs/core`
  to its source (`vitest.config.ts`), never a stale `dist`.
- `~/.claude/projects/*` folder names start with `-`: prefix with `./` in shell globs (`ls ./*/x.jsonl`).
- In Chrome, don't press a real Ctrl+O in the terminal: if the take-over ever failed, the native file dialog would
  block the browser session. Dispatch the key from a script instead.
- **Live streaming without real sessions:**
  `node scripts/simulate-session.mjs --dir /tmp/cvj-projects --speed 0.5` with
  `CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects npm run dev:sessions`.
- **Session-only, gone with this session, nothing needed from them:**
    - dev servers on 127.0.0.1:5180 (`npm run dev`, sessions off) and :5181 (live, reading only `/tmp/cvj-projects`);
    - `/tmp/cvj-projects` (simulated logs), `/tmp/mmd` (a Mermaid renderer used to check `ARCHITECTURE.md`'s diagrams);
    - `/tmp/ccsurvey` (one-off analysis scripts over the user's real logs, local only), `/tmp/ref-agentloggif/repo` (a
      clone of the reference project, agent-log-gif);
    - `/tmp/cvj29` (the log survey and match-shape scripts, and `out/redacted.jsonl`, the user's log redacted).
- **For the user's other project, not this one:** jira-sdlc-web's `core/run_costs.read_usage` reads per-message usage
  from `claude -p` stream-json. That usage is a start-of-message snapshot (output about 1.6% of real), so `tokens_cost`
  undercounts output. Reported to the user 2026-11-29; whether they filed it there is not known.
