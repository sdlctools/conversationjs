# Where the work stands, and what comes next

Handoff written 2026-11-29, after phase 2 of live streaming and `ARCHITECTURE.md` were merged into the epic branch, and
a bug found while writing this was fixed on its own branch. Read [`ARCHITECTURE.md`](../ARCHITECTURE.md) first (how
everything fits), then [`docs/design/live-streaming.md`](design/live-streaming.md) (the epic's design), then this
file. The board is [`KANBAN.jsonl`](../KANBAN.jsonl). To resume: **"Read docs/next.md and continue."**

## Where we stopped

conversationjs is three packages: `@conversationjs/core`, `/react` and `/server`, plus the example app. It replays and
**live-streams** Claude Code session logs as a terminal in the browser, with stats. The **live-streaming epic** is
being assembled on the local branch `feature/live-streaming`, where phases 1 and 2 (CVJ-23, CVJ-24) and
`ARCHITECTURE.md` (CVJ-31) are merged.

The last thing built is **CVJ-32**, a fix on `feature/CVJ-32-sse-write-after-end`: since SSE gzip (CVJ-24), a viewer
disconnecting caused an unhandled "write after end". Every test passed, but vitest exited 1. It is **waiting for the
user's approval to merge**.

The user was then asked which phase 3 card to start, and hasn't answered. **Don't start a phase 3 card before they
choose.**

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
  merged). No open PRs. CI is green on both.
- **Local only:** `feature/live-streaming` holds 23 commits beyond `development`, plus this handoff. It was **never
  pushed**. `feature/CVJ-32-sse-write-after-end` (`107c5c4`) branches from it, awaiting approval.
- **Uncommitted:** nothing. No stash, one worktree.
- **To finish CVJ-32, when the user approves:**
  `git switch feature/live-streaming && git merge --no-ff feature/CVJ-32-sse-write-after-end`, then mark CVJ-32 done
  in `KANBAN.jsonl`, commit, and `git branch -d feature/CVJ-32-sse-write-after-end`.
- **Checks** (2026-11-29, by exit code):
    - On `feature/CVJ-32-…`: `npm run typecheck` 0, `npx vitest run` 0 (108 tests, five runs).
    - On `feature/live-streaming`: `npm run check:packages` 0 and `npm run build:example` 0. `npx vitest run` exits
      **1** there, because of the bug CVJ-32 fixes.

## Open decisions (waiting on the user)

1. **Merge the CVJ-32 fix** into `feature/live-streaming`?
   Recommended, not yet agreed: yes. Without it the epic branch's test run exits 1.
2. **Which phase 3 card first?** CVJ-26 (token access), CVJ-28 (several stations on one page), CVJ-29 (redaction),
   CVJ-27 (TLS, needs CVJ-26), CVJ-30 (viewer app).
   Recommended, not yet agreed: CVJ-28 if seeing the jira-sdlc stations together is the near-term goal (it works over
   SSH tunnels without CVJ-26); otherwise CVJ-26.
3. **Keep or drop CVJ-30** (a prebuilt dashboard served by `npx conversationjs serve`, for people with no front end)?
   The user asked what it was for and got an answer, but didn't decide.
   Recommended, not yet agreed: keep it as optional P3, or drop it if that audience doesn't matter.
4. **When to bring the epic into `development`** (one PR from `feature/live-streaming`), and whether to push the epic
   branch to GitHub meanwhile as a backup?
   Recommended, not yet agreed: push it as a backup now. PR it once the user is happy with phase 3, or earlier.
5. **License holder** (CVJ-5): the three MIT `LICENSE` files say "conversationjs contributors". This blocks
   publishing (CVJ-6).
6. **CVJ-22** (the design) is still "review" on the board, although the user approved building on it ("keep the
   design on this branch and build phase 1 on top of it"). Recommended: mark it done.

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

1. Get the answers to the open decisions above (1 and 2 first).
2. CVJ-32: merge it as above when approved.
3. Start the chosen phase 3 card: move it to in-progress on a `feature/CVJ-<n>-<slug>` branch from
   `feature/live-streaming`, build it, check it by exit code, move it to review, then ask to merge.
4. Then the rest of the board's backlog (`KANBAN.jsonl`, by priority).

## Environment and gotchas

- Node 24 here (development needs ≥ 22.18; the packages promise ≥ 20.19). `npm install` at the root; `npm run build`
  before scripts that import `packages/*/dist`.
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
