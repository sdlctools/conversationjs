# Stack: sdlctools/conversationjs

Written by jst-survey on 2026-11-29 from `development` at `8db28b6`.

## What it is

conversationjs replays and live-streams Claude Code session logs as a terminal in the browser, with stats, and redacts
a log before it's shared. It's an npm-workspaces monorepo of four libraries (`@conversationjs/core`, `/react`,
`/server`, `/redact`) plus one app: the Vite example in `examples/react-demo`. The example runs against the libraries'
sources through Vite aliases. Its `vite.config.ts` also loads the server's Vite plugin
(`packages/server/src/index.ts`), which serves session logs at `/__conversationjs/v1`. That plugin stays off unless
the server runs in sessions mode (`npm run dev:sessions`, or `CONVERSATIONJS_SESSIONS=1`). No database, no backend
apart from that plugin, no Docker.

## Project type

| | Value | Evidence |
| -- | -- | -- |
| Repo layout | `single` | the `repo_strategy` row. One repo, npm workspaces: `packages/core`, `packages/react`, `packages/server`, `packages/redact`, `examples/react-demo` |
| Run pattern | `vite-spa` | the only long-running process is the example's Vite dev server. Its only "backend" is the server package's plugin inside that same Vite process. The libraries themselves are `toolchain` (build, test, nothing listening) |

## Components

| Component | What it does | Runs as | Listens on (main) | Ready when |
| -- | -- | -- | -- | -- |
| demo | the example app: sample, files, URLs and (sessions mode) sessions followed live | `npm run dev -w @conversationjs/example-react -- --port <P> --strictPort` (sessions mode: `npm run dev:sessions -w @conversationjs/example-react -- --port <P> --strictPort`) | `127.0.0.1:5180` | `GET http://127.0.0.1:<P>/` → 200 (verified on a fresh worktree: ready in about 1 s) |
| core build | `packages/core/dist`, needed by the demo's config at load time and by the simulator | `npm run build -w @conversationjs/core` (about 1 s) | nothing | exit 0, before the demo starts |
| simulator | writes a made-up live session into a projects folder, line by line | `node scripts/simulate-session.mjs --dir <scratch> --loop`, by hand | nothing | not run by the stack |

The flags have to go through the workspace script, as above. The root's `npm run dev -- --port <P>` doesn't pass them
to Vite: the inner `npm run dev -w …` takes them as its own options, and Vite then reads `<P>` as its root folder.
`--strictPort` matters because `vite.config.ts` sets `port: 5180` without it. If the port is taken, Vite silently moves
to the next free one, which a stack mustn't allow.

## Resources in two places

Each cell: **shared**, **own copy**, **copied in**, or **absent**, and how, in a few words.

| Resource | Main checkout | Issue worktree (instance N) | Why |
| -- | -- | -- | -- |
| Demo dev server port | `5180` (README, `vite.config.ts`). The human sometimes runs a second, live server on `5181` by hand | own copy: one port derived from N, passed as `--port <P> --strictPort`, never 5180 or 5181 | two copies of the demo must not take each other's port. Vite's HMR WebSocket shares the HTTP port, so one port is enough |
| Bind address | `127.0.0.1` (`vite.config.ts`) | the same `127.0.0.1` | the server's access check (`packages/server/src/access.ts`) accepts only local Host and Origin headers. Chrome on this machine opens `http://127.0.0.1:<P>/` |
| Session-logs folder (`CONVERSATIONJS_PROJECTS_DIR`) | plain `npm run dev`: none, nothing is read. In sessions mode the human uses `/tmp/cvj-projects` (the simulator's folder) by hand | own copy: `/tmp/cvj-projects-<N>`, created on start, **always** exported to the demo, in both modes | the consent rule (the local `HANDOFF.md`, "How we work"): never run against the real `~/.claude/projects`. Exporting it even for plain `dev` means an inherited `CONVERSATIONJS_SESSIONS=1` can still only reach the scratch folder. Own per instance because the simulator always writes session `simulated-1`, and two would collide |
| Sessions mode | off unless the human runs `dev:sessions` | off by default (`npm run dev`). `./stack start --sessions` runs `dev:sessions`, reading only `/tmp/cvj-projects-<N>` | decided by the user (2026-11-29). A QA run on a live-streaming issue fills the folder with the simulator by hand |
| `~/.claude/projects`, `~/.claude/sessions/` | never read by the stack | absent: never read, never passed to anything | consent rule. `~/.claude/sessions/*.key` holds a credential |
| `node_modules` (root, and `examples/react-demo/node_modules`) | installed | own copy: `npm ci` in the worktree (about 1 s with the npm cache, as CI does it) | a branch's lockfile change needs its own install. The workspace links (`node_modules/@conversationjs/* → ../../packages/*`) must point into the worktree, not the main checkout |
| `packages/core/dist` | built (ignored) | own copy: `npm run build -w @conversationjs/core` on every start, before the demo | `vite.config.ts` imports the server's sources, which import `@conversationjs/core` from `dist`. Without the build the demo fails to load its config (verified). Rebuilt each start so the plugin and the simulator see the branch's core |
| `packages/{react,server,redact}/dist`, `examples/react-demo/dist` | built when the human runs `check:packages` / `build:example` | absent: built only by those checks | the demo develops against sources (Vite aliases). Only `npm run dev:dist` and CI's checks need them |
| Env and secrets files | none for the app. `.jst/jira-sdlc-tools.local.env` is jira-sdlc's, not the app's | absent: nothing copied in | the app reads only `CONVERSATIONJS_SESSIONS`, `CONVERSATIONJS_PROJECTS_DIR` and `USE_DIST` from the environment, no secrets |
| Database, cache, queue | absent | absent | none in the repo |
| Gitignored `examples/private/e01fbb94-….jsonl` | the user's real conversation log, gitignored | absent: never copied in | the local `HANDOFF.md`: a real log that holds a credential, given only for redaction work |

## Diagram

```mermaid
flowchart LR
  subgraph main["Main checkout"]
    m_demo["demo (Vite) 127.0.0.1:5180"] -. "sessions mode only" .-> m_logs[("/tmp/cvj-projects")]
    m_sim["simulator, by hand"] --> m_logs
  end
  subgraph inst["Issue worktree (instance N)"]
    i_core["core build (dist)"]
    i_demo["demo (Vite) 127.0.0.1 port from N"] --> i_core
    i_demo -. "sessions flag only" .-> i_logs[("/tmp/cvj-projects-N")]
    i_sim["simulator, by hand"] --> i_logs
  end
  chrome["Chrome (QA run)"] --> m_demo
  chrome --> i_demo
  real[("~/.claude/projects (never read)")]
```

## What the stack needs from the host

- **Ports:** one per instance, the demo's (HTTP and HMR together), derived from N, bound to `127.0.0.1`. The range
  must avoid `5180` and `5181` (main checkout) and Vite's default `5173`.
- **Subnet:** none. **Names it makes:** no containers, networks or volumes. Only the folder `/tmp/cvj-projects-<N>` and
  the instance's dev-server process.
- **Instances at once:** bounded only by ports and memory (one Vite process each). No scarce resource.
- **Prerequisites:** Node ≥ 24 (`.nvmrc`: 24; `engines`; CI runs 24 and 26) and npm, with network or a warm npm cache
  for `npm ci`. No Docker.
- **Shared services the main checkout must have running:** none.
- **Environment:** export `CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects-<N>` to the demo every time, and leave
  `USE_DIST` unset.
- No `stack.d/resources.conf` exists.

## What the executor can check with nothing running

After `npm ci`, all with no services up (this is CI's order, `.github/workflows/ci.yml`):

- `npm run typecheck`: needs no `dist`.
- `npm test`: vitest, aliased to sources. The server tests use a temp folder and ephemeral ports, so they're safe to
  run in parallel with other instances.
- `npm run check:packages`: builds all four packages, then publint and are-the-types-wrong.
- `npm run build:example`: builds the example against the built packages.

None needs the demo running. Checking the page in Chrome needs the instance's demo started.

## Changes to the existing stack

none (no `./stack`, no `.jst/bootstrap.sh`).

## Before jst-stack

none.

## Open questions

none.

## Notes

- `README.md`'s quick start runs `npm run dev` from the root, which can't take a `--port` (see *Components*). Nothing
  breaks for the human on 5180, but the stack has to call the workspace script.
- `vite.config.ts` has `port: 5180` without `strictPort`. When 5180 is taken, plain `npm run dev` in the main checkout
  quietly moves to 5181 or higher, where the human's live server usually runs.
- The README's simulator recipe builds core first (`npm run build -w @conversationjs/core && …`). That build is also
  what plain `npm run dev` needs on a fresh clone, and the quick start doesn't say so.
- Answered by the user on 2026-11-29: the instance's one service is the demo on its own port, with no database. A QA
  run opens it in Chrome. Sessions mode is opt-in (`--sessions`) and reads only the instance's scratch folder.

## Changes

- 2026-11-29 jst-survey: written.
