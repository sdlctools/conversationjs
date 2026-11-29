# Where the work stands, and what comes next

Handoff written 2026-11-29, after phase 2 of live streaming and `ARCHITECTURE.md` were merged into the epic branch;
updated the same day after the epic was pushed and PR'd (#3) and its CI fixed (CVJ-32, CVJ-33). Read [`ARCHITECTURE.md`](../ARCHITECTURE.md) first (how
everything fits), then [`docs/design/live-streaming.md`](design/live-streaming.md) (the epic's design), then this
file. The board is [`KANBAN.jsonl`](../KANBAN.jsonl). To resume: **"Read docs/next.md and continue."**

## Where we stopped

conversationjs is three packages: `@conversationjs/core`, `/react` and `/server`, plus the example app. It replays and
**live-streams** Claude Code session logs as a terminal in the browser, with stats. The **live-streaming epic** is
assembled on `feature/live-streaming`: phases 1 and 2 (CVJ-23, CVJ-24), `ARCHITECTURE.md` (CVJ-31), and two fixes are
merged there. CVJ-32 fixed SSE "write after end". CVJ-33 made PR #3's CI pass: the Node 20.19 job used the removed
`findSessions`, and a closed `ConversationServer` still accepted WebSocket upgrades, which raced the reconnect test.
Then CVJ-34 made Node 24 the minimum everywhere (the user's decision); CI runs 24 and 26.

The epic is pushed up to CVJ-33 (CVJ-34 and the board after it are local, until the user asks to push), and **PR #3** (`feature/live-streaming` → `development`) is open for the user to merge.

**Next: CVJ-29 (redaction)**, chosen by the user 2026-11-29. Not started. It's a big feature, so per "Planning" below:
write its design first (a section in `docs/design/live-streaming.md` or its own file), put the open questions to the
user, and build only once they agree.

**Don't commit `examples/e01fbb94-5584-4e4b-bd41-893f5954f22c.jsonl`** (untracked). The user put it there
(2026-11-29) as material for CVJ-29 ("reducting existing conversation", confirmed as redaction). It's a real
conversation log, so the consent rule below applies. The user has given it for that feature; don't read it for anything else.

## How we work (agreed with the user)

- **Commits:** "Every logical change you commit without asking me." (2026-11-29). One commit per logical change.
  Message attribution: `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- **Pushing:** only when the user asks. Each push so far was asked for; no standing permission.
- **Branches** (2026-11-29):
    - A standalone feature: `feature/<slug>` from `development`. Once approved, push it and open a PR into
      `development` (`gh pr create --base development`).
    - Part of the live-streaming epic: "create branch for each feature like feature/CVJ-X-slug then when approved
      merge into feature/live-streaming". Merge with `--no-ff`, mark the card done, delete the branch.
    - The user merges PRs into `development` themselves (PRs #1 and #2). Never merge a PR; never commit to `main`.
- **Board:** each piece of work is a card (`CVJ-n`) in `KANBAN.jsonl`: in-progress when its branch starts, review when
  built, done when merged. "Split it into sub-features, so each one will go as a separate issue."
- **Consent:** "I need to explicitly give consents to read my conversations" (2026-11-29). **Never run the server
  against the real `~/.claude/projects`** (`npm run dev:sessions` without `CONVERSATIONJS_PROJECTS_DIR`). Use the
  simulator (below). Never read `~/.claude/sessions/` (Claude Code's process registry; its `.key` files hold a
  credential).
- **Planning:** "Less hacks/workarounds, more long term architectural solutions." Design first for big features (as in
  `docs/design/live-streaming.md`), with open questions put to the user before building.

## Git state (checked 2026-11-29)

- **On GitHub** (`sdlctools/conversationjs`, private): `main` at `e5e9501`, `development` at `25e001c` (PRs #1 and #2
  merged). `feature/live-streaming` is pushed up to `2170c7a` (CVJ-33 and its handoff); CVJ-34 and later commits are
  local only. **PR #3** is open into `development`: the user merges it.
- **Local:** only `feature/live-streaming` besides `main`/`development`; no feature branches, no stash, one worktree.
- **Uncommitted:** only the user's `examples/e01fbb94-….jsonl` (leave it untracked, see above).
- **Checks** on `feature/live-streaming` (2026-11-29, by exit code, after CVJ-34): `npm run typecheck`, `npm test` (110
  tests; five runs under full CPU load before CVJ-34), the built-package step from `ci.yml`, `npm run check:packages`,
  `npm run build:example` and the three `npm pack --dry-run` all 0. CI on PR #3 passed on `2170c7a` (Node 20.19, 22, 24, 26); see `gh pr checks 3` for later pushes.

## Open decisions (waiting on the user)

1. **License holder** (CVJ-5): the three MIT `LICENSE` files say "conversationjs contributors". Asked who should hold
   the copyright, the user answered "MIT" (2026-11-29), which is already the license. Not resolved: ask whether
   "conversationjs contributors" stays (then CVJ-5 is done) or a name goes there. This blocks publishing (CVJ-6).
2. **CVJ-29's design questions**, once written (not yet).

Settled 2026-11-29: CVJ-29 first; CVJ-30 kept (optional P3); CVJ-22 done; Node 24 as the minimum (CVJ-34).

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
- **Docs:** README, package READMEs, `docs/DESIGN.md`, `docs/design/live-streaming.md`, `ARCHITECTURE.md`.

## To do, in order

1. CVJ-29: design, questions to the user, then build it on `feature/CVJ-29-redaction` from `feature/live-streaming`
   (in-progress → review → ask to merge). Check everything by exit code.
2. Then the rest of the board's backlog (`KANBAN.jsonl`, by priority).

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
- tsdown emits `.mjs` for the Node platform: the server's config sets `fixedExtension: false`.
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
    - `/tmp/ccsurvey` (one-off analysis scripts over the user's real logs, local only), `/tmp/ref-agentloggif` (a clone of
      the reference project).
- **For the user's other project, not this one:** jira-sdlc-web's `core/run_costs.read_usage` reads per-message usage
  from `claude -p` stream-json. That usage is a start-of-message snapshot (output about 1.6% of real), so `tokens_cost`
  undercounts output. Reported to the user 2026-11-29; whether they filed it there is not known.
