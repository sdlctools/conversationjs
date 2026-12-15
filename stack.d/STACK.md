# Stack: conversationjs

Written by /stack:survey on 2026-12-15 from `development` at `9d0bf71`.

## What it is

conversationjs replays Claude Code session logs as a terminal in the browser. It can also follow a session live,
show its stats, mask its secrets, and export it as a GIF. It's an npm-workspaces monorepo with six libraries
(`@conversationjs/core`, `/react`, `/element`, `/export`, `/server`, `/redact`) and one app, the site in
`examples/react-demo` (conversationjs.dev): the player, Export GIF, Redact, Get the code, the MDX blog, Publish a skill
and For agents. The site runs on Vite against the libraries' sources, through aliases. Its `vite.config.ts` also loads
the server package's Vite plugin (`packages/server/src/index.ts`), which serves session logs at `/__conversationjs`.
That plugin stays off unless the dev server runs in sessions mode (`dev:sessions`, or `CONVERSATIONJS_SESSIONS=1`).
There is no database, no Docker, and no backend apart from that plugin inside the same Vite process.

## Project type

| | Value | Evidence |
| -- | -- | -- |
| Repo layout | `single` | one repo, no `.gitmodules`. npm workspaces: `packages/{core,react,server,redact,export,element}`, `examples/react-demo` |
| Run pattern | `vite-spa` | the only long-running process is the site's Vite dev server. Its only "backend" is the server package's plugin, inside that same process. The libraries themselves are `toolchain` (build and test, nothing listening) |

Members: none

## Components

| Component | What it does | Runs as | Listens on (main) | Ready when |
| -- | -- | -- | -- | -- |
| web (the site) | the site in dev mode: the player, Export GIF, Redact, Get the code, the blog. In sessions mode it also follows sessions live | `npm run dev -w @conversationjs/example-react -- --host 127.0.0.1 --port <P> --strictPort` (sessions mode: `npm run dev:sessions -w …` with the same flags) | `127.0.0.1:5180` | `GET http://127.0.0.1:<P>/` → 200 |
| core build | `packages/core/dist`, which the site's config needs when it loads (it imports the server's sources, which import `@conversationjs/core` from `dist`). The simulator needs it too | `npm run build -w @conversationjs/core`, on every `start`, before web | nothing | exit 0 |
| simulator | writes a made-up live session into a projects folder, one line at a time | `node scripts/simulate-session.mjs --dir <folder> --loop` | nothing | by hand, not run by the stack |
| `conversationjs serve` | the server package's own CLI: serves sessions live | `node packages/server/dist/cli.js serve` | `:4777` (its default) | by hand, not run by the stack |
| static preview | the deployed site, built (`npm run build:static`) and previewed | `npm run preview -w @conversationjs/example-react` | Vite's default preview port, `:4173` | by hand, not run by the stack |

The flags must go through the workspace script, as above. The root's `npm run dev -- --port <P>` doesn't pass them on
to Vite. `--strictPort` matters because `vite.config.ts` sets `port: 5180` without it: if the port is taken, Vite
quietly moves to the next free one.

## Resources in two places

Each cell: **shared**, **own copy**, **copied in**, or **absent**, and how, in a few words.

| Resource | Main checkout | Another checkout (instance N) | Why |
| -- | -- | -- | -- |
| web's port | `5180` (`vite.config.ts`, `MAIN_WEB_PORT`). The human sometimes runs a second, live dev server on `5181` by hand | own copy: the instance's one port, passed as `--port <P> --strictPort` | two dev servers can't bind one port. Vite's HMR WebSocket shares the HTTP port, so one port is enough |
| Bind address | `127.0.0.1` (`vite.config.ts`) | the same: `--host 127.0.0.1` | the server's access check (`packages/server/src/access.ts`) accepts only local Host and Origin headers |
| Session-logs folder (`CONVERSATIONJS_PROJECTS_DIR`) | `CONVERSATIONJS_PROJECTS_DIR` when set, else `/tmp/cvj-projects` (the simulator's) | own copy: `/tmp/cvj-projects-<N>`, created on `start`, exported to web in both modes, removed by `teardown` | the consent rule (`AGENTS.md`, "Never"): never read `~/.claude/projects`. Exported in both modes, so sessions mode, however it is turned on, can reach only the scratch folder. Own per instance because the simulator always writes session `simulated-1`, and two would collide |
| Sessions mode | off unless the human runs `dev:sessions` | off by default. `CONVERSATIONJS_SESSIONS=1` (or `true`, `yes`, any case: the app's own switch, read as `sessionsOptedIn` reads it) in `start`'s environment runs `dev:sessions`; unset or anything else, plain `dev`. No flag: a host passes a variable, never a project's own flag. The stack decides the mode once and starts Vite with `CONVERSATIONJS_SESSIONS` and `USE_DIST` unset; `status` names the mode | the user's decisions (off by default, 2026-11-29; the app's variable as the switch, 2026-12-15, CVJ-106). A QA run on a live-streaming issue fills the folder with the simulator by hand |
| `~/.claude/projects`, `~/.claude/sessions/` | never read by the stack | absent: never read, never passed to anything. The stack refuses a session-logs folder under `~/.claude` | the consent rule. `~/.claude/sessions/*.key` holds a credential |
| `node_modules` (root and `examples/react-demo/node_modules`) | installed. The stack installs only when it's missing, and never reinstalls the human's | own copy: `npm ci` when it's missing or `package-lock.json` changed since the last install (a stamp in `node_modules`) | a branch can change the lockfile. The workspace links (`node_modules/@conversationjs/*`) must point into the worktree, not the main checkout |
| `packages/core/dist` | built on every `start` | own copy: built on every `start` | the site's config needs it when it loads. Rebuilt each start so the plugin and the simulator see the branch's core |
| Other `dist` folders, `examples/react-demo/dist`, `dist-ssr` | built when the human runs `check:packages` or `build:static` | absent: built only by those checks | the site develops against sources (Vite aliases). Only `dev:dist`, `build:example`, `build:static` and CI need them |
| Env and secrets files | none for the app. `.jst/jira-sdlc-tools.local.env` (ignored) is jira-sdlc's, not the app's | absent: nothing copied in | the app reads only `CONVERSATIONJS_SESSIONS`, `CONVERSATIONJS_PROJECTS_DIR` and `USE_DIST`, plus `VITE_SITE_URL` and `DEPLOY_TARGET` for the deployed build. No secrets |
| `examples/private/` (ignored) | the human's real logs and export trials | absent: never copied in | `AGENTS.md`: real logs hold secrets, and nothing from there is ever added |
| `HANDOFF.md` (ignored) | the human's local handoff between sessions | absent | local to the main checkout, not the app's |
| Browser storage | the main origin's | own copy, in practice: each port is its own origin | nothing to do |
| Database, cache, queue, Docker | absent | absent | none in the repo |

## Diagram

```mermaid
flowchart LR
  subgraph main["Main checkout"]
    m_core["core build (dist)"]
    m_web["web (Vite) 127.0.0.1:5180"] --> m_core
    m_web -. "sessions mode only" .-> m_logs[("/tmp/cvj-projects")]
    m_sim["simulator, by hand"] --> m_logs
  end
  subgraph inst["Another checkout (instance N)"]
    i_core["core build (dist)"]
    i_web["web (Vite) 127.0.0.1, the instance's port"] --> i_core
    i_web -. "CONVERSATIONJS_SESSIONS=1 only" .-> i_logs[("/tmp/cvj-projects-N")]
    i_sim["simulator, by hand"] --> i_logs
  end
  chrome["Chrome (QA run)"] --> m_web
  chrome --> i_web
```

## Instances and ports

The project's decisions, which `/stack:build` writes into `stack.d/resources.conf`; adjust them on
the survey's pull request. The ranges are `stack-resources.sh propose`'s defaults.

| Decision | Value | Why |
| -- | -- | -- |
| Issues' worktrees | `16-31` | the default: sixteen at once. One Vite process each, no scarce resource |
| Playgrounds | `8-15` | the default |
| Jobs | `4-7` | the default |
| Trials | `2-3` | the default |
| Long-running services | 1: web | the only thing an instance reaches by address. Vite's HMR shares its port, and the sessions plugin runs inside it |
| Ports per instance | 1 | 1 is already a power of two. A second service later means the next survey and build recompute `resources.conf` |

## What the stack needs from the host

- **Ports:** one per instance, web's (HTTP and HMR together), bound to `127.0.0.1`. The block must stay clear of
  `5180` (the main checkout's web), `5181` (the human's second, live dev server), `5173` (Vite's default dev port),
  `4173` (Vite's preview) and `4777` (`conversationjs serve`). Today's block starts at `25000`, which is clear of all
  of them.
- **Test and check servers:** the server package's tests listen on ephemeral ports (the OS's free one), in a temp
  folder. They aren't in the block, and they run safely beside other instances.
- **Subnet:** none. **Names it makes:** no containers, networks or volumes. Only the instance's home
  (`~/.local/state/cvj/i<N>`: PID files, `web.mode`, logs), the folder `/tmp/cvj-projects-<N>`, and the web process.
  The main checkout's home is `~/.local/state/cvj/main`.
- **The project's own keys** in `resources.conf` today, kept: `NAME_PREFIX=cvj`, `MAIN_WEB_PORT=5180`,
  `PROJECTS_DIR_BASE=/tmp/cvj-projects`.
- **Prerequisites:** Node ≥ 24 (`.nvmrc`, `engines`; CI runs 24 and 26) and npm. `./stack` finds them through fnm's
  default alias (`~/.local/share/fnm/aliases/default/bin`), with `NODE_BIN` overriding that, else the `node` on `PATH`,
  because a caller may run it with a small `PATH`. Also `curl`, `ss` (iproute2) and `setsid` (util-linux). `npm ci`
  needs the network or a warm npm cache. No Docker.
- **Shared services the main checkout must have running:** none.
- **Environment for web:** `CONVERSATIONJS_PROJECTS_DIR` set to the instance's folder every time; `USE_DIST` and
  `CONVERSATIONJS_SESSIONS` unset. The stack has already read `CONVERSATIONJS_SESSIONS` from `start`'s environment and
  chosen the script (`dev` or `dev:sessions`), so the mode is decided once.

## What can be checked with nothing running

After `npm ci`, all with no services up (CI's order, `.github/workflows/ci.yml`):

- `npm run typecheck`: needs no `dist`.
- `npm test`: vitest, aliased to sources (Node for core and server, jsdom for react, element, export and the site).
  The server tests use a temp folder and ephemeral ports. Read the result by its exit code (`AGENTS.md`).
- `npm run check:packages`: builds the six packages, then publint and are-the-types-wrong.
- `npm run build:static && npm run check:static-build && npm run check:blog-build`: the site as deployed, against the
  built packages (it needs `check:packages`'s build first, or `npm run build`).
- CI's smoke run of the built packages (play the sample, list sessions, redact a line, export a GIF) needs only the
  builds.

None of them needs web running. Checking a page in Chrome needs the instance's web started.

## Changes to the existing stack

The repo has a `./stack` under `# controlfreak-stack-contract: 1` (written by jst-stack on 2026-11-29), its
`stack.d/lib.sh`, `stack.d/resources.conf` and `stack.d/README.md`, and jira-sdlc's per-checkout hooks
`.jst/bootstrap.sh` and `.jst/teardown.sh`. `/stack:build` regenerates the stack under contract 3. What the stack does
today (above) carries over: the verbs `start`, `stop`, `teardown`, `status` and `bootstrap`; the steps of `start`
(check the host, make the home, prepare `node_modules`, build core, make the session-logs folder, start web, wait for
web); the sessions switch (then `--sessions`; since CVJ-106, `CONVERSATIONJS_SESSIONS` on `start`); the refusals (an
instance in the main checkout, a session-logs folder under `~/.claude`, `teardown` without `--instance` or while web
runs); and the URLs line `{"urls": {"demo": …}}` on stdout.

| Today | Decided | Why |
| -- | -- | -- |
| one instance range `INSTANCE_MIN=1`..`INSTANCE_MAX=100`, at `PORT_BASE=25000`, `PORT_COUNT=1000` | the four kinds' ranges and 1 port per instance (*Instances and ports*). `NAME_PREFIX` and `MAIN_WEB_PORT` stay | contract 3 hands out N by kind |
| the caller names N (`--instance N`): `.jst/bootstrap.sh` finds the N this worktree claimed in `~/.local/state/cvj/i*/owner` (the executor's `instance.sh`), then runs `./stack start --instance N` | `./stack start --instance auto --kind issue` picks the lowest free N of the kind's range and records it in its home's owner file. The host calls that instead of the hook | contract 3: `./stack` hands out N |
| `.jst/teardown.sh` stops and tears down the worktree's claimed N, after checking the owner file is this worktree's, then removes the owner file (releases the claim) | `./stack` stops, tears down and releases its own instance, refusing an N the checkout doesn't own | the hook's work moves into `./stack`. The hook files are the host's |
| the instance's home is `CF_INSTANCE_HOME`, else `~/.local/state/cvj/i<N>`, and the main checkout is `CF_MAIN_CHECKOUT`, else git's main worktree (controlfreak's variable names) | contract 3's names for the instance's home and the main checkout | the contract changes. The default paths under `~/.local/state/cvj/` stay |

## Before the build

none.

## Open questions

none.

## Notes

- No instance of today's stack exists on this machine (`~/.local/state/cvj/` is absent), so nothing has to be moved
  or torn down before the new ranges apply.
- `.jst/STACK.md` was the earlier survey (jst-survey, 2026-11-29, at `8db28b6`). This document supersedes it as
  `/stack:build`'s input, and it was removed on this branch. It described four libraries and a "demo"; the repo now
  has six (`export` and `element` were added) and calls the app the site.
- `stack.d/README.md` also still says "four libraries". `/stack:build` rewrites it.
- `vite.config.ts` sets `port: 5180` without `strictPort`. When 5180 is taken, plain `npm run dev` in the main checkout
  quietly moves to 5181 or higher, where the human's live dev server usually runs.
- The root's `npm run dev` can't take `--port` (see *Components*). That doesn't matter for the human on 5180, but the
  stack has to call the workspace script.
- The export's tests and CLI use `skia-canvas`, a native dev dependency, and `harfbuzzjs` WebAssembly. Both come in with
  `npm ci`. Nothing in the stack starts them.

## Changes

- 2026-12-15 /stack:survey: written, from the earlier `.jst/STACK.md` and the contract-1 `./stack`. Six packages now, the
  static build and blog added. Contract 1's single instance range becomes contract 3's four kinds.
- 2026-12-15 CVJ-106: the sessions switch is `CONVERSATIONJS_SESSIONS` in `start`'s environment (the contract's rule for
  a stack's own switches: a variable with a default, never `STACK_*`); `--sessions` and `STACK_SESSIONS` are gone.
