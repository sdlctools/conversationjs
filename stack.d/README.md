# This app's stack

Pattern: vite-spa, plus a core build before the dev server, an opt-in sessions mode, and a session-logs scratch
folder for each instance.
Written by jst-stack on 2026-11-29 from `.jst/STACK.md` at `f7bc370`. The human's answers: run the trial (yes). The
survey's answers (in `.jst/STACK.md`): the instance's one service is the demo on its own port, with no database;
sessions mode is opt-in and reads only the instance's scratch folder.

| File | What it holds |
|---|---|
| `../stack` | the verbs, each a list of named steps, with the main checkout and instance N side by side |
| `resources.conf` | the host resources: the name prefix, the instance range, the port block, and the project's own keys (`MAIN_WEB_PORT`, `PROJECTS_DIR_BASE`) |
| `lib.sh` | generic helpers, unchanged from the vite-spa example: `step`, `read_conf`, services by PID file, ports, HTTP waits |
| `../.jst/bootstrap.sh`, `../.jst/teardown.sh` | the executor's hooks: start this worktree's claimed instance, then stop it, tear it down and release the claim |

## Services

| Service | Runs | Main checkout | Instance N | Ready when |
|---|---|---|---|---|
| core build | `npm run build -w @conversationjs/core`, on every `start`, before the demo | the same | the same | exit 0 |
| web (the demo) | `npm run dev -w @conversationjs/example-react -- --host 127.0.0.1 --port <port> --strictPort` (`dev:sessions` with `--sessions`) | `MAIN_WEB_PORT` (5180) | `PORT_BASE + (N - INSTANCE_MIN) × PORTS_PER_INSTANCE` (25000 + N − 1) | `GET /` → 200 |

The flags go through the workspace script. The root's `npm run dev -- --port` doesn't pass them on to Vite.
`--strictPort` makes a taken port fail instead of moving to the next one, which `vite.config.ts` would otherwise allow.

**Switch:** `--sessions` on `start`, or `STACK_SESSIONS=1`, runs `dev:sessions`. The default is plain `dev`, which reads
nothing. The stack unsets an inherited `CONVERSATIONJS_SESSIONS` and `USE_DIST`, so only the switch decides the mode.
`status` reports the mode the server was started in. To switch modes, run `stop`, then `start` again.

## What an instance shares and what it gets

| Asset | Shared or isolated | Why | How |
|---|---|---|---|
| the demo's port | isolated | two dev servers can't bind one port. Vite's HMR shares the HTTP port | the instance's one port, never 5173, 5180 or 5181 |
| the bind address | the same `127.0.0.1` | the server's access check accepts only local Host and Origin headers | `--host 127.0.0.1` |
| the session-logs folder | isolated | the consent rule: never `~/.claude/projects`. The simulator always writes `simulated-1`, so two instances would collide | `CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects-<N>`, created on `start` and exported in both modes, removed by `teardown` |
| `node_modules` | isolated | a branch can change the lockfile, and the workspace links must point into the worktree | `npm ci` when it's missing or `package-lock.json` changed since the last install |
| `packages/core/dist` | isolated | the demo's config needs it at load time, and the plugin should see the branch's core | rebuilt on every `start` |
| other `dist` folders | absent | the demo runs against sources (Vite aliases) | built only by `check:packages` and `build:example` |
| `~/.claude/projects`, `~/.claude/sessions/` | never read | consent rule. `sessions/*.key` holds a credential | the stack refuses a session-logs folder under `~/.claude` |
| browser storage | isolated in practice | each port is its own origin | nothing to do |

The main checkout's PID files and logs are in `~/.local/state/cvj/main`. An instance's are in its home
(`CF_INSTANCE_HOME`, else `~/.local/state/cvj/iN`). `teardown` removes all of it except the logs, plus the instance's
`/tmp/cvj-projects-<N>`. In the main checkout the session-logs folder is `CONVERSATIONJS_PROJECTS_DIR` when set,
else `/tmp/cvj-projects` (the simulator's default).

## Seed data

None. In sessions mode a QA run fills the instance's folder by hand:
`node scripts/simulate-session.mjs --dir /tmp/cvj-projects-<N> --loop`.

## Ignored files the app needs

None. The app reads only `CONVERSATIONJS_SESSIONS`, `CONVERSATIONJS_PROJECTS_DIR` and `USE_DIST`, with no secrets.
`.jst/jira-sdlc-tools.local.env` belongs to jira-sdlc and is never copied. The real log (gitignored)
`examples/private/e01fbb94-….jsonl` is never copied.

## Shared services that must already run

None. `SHARED_PORTS` is left out.

## Host prerequisites

Each row is a check in the step "Check the host".

| What | Check |
|---|---|
| Node ≥ 24 and npm (fnm's default alias; `NODE_BIN` overrides it, else the `node` on `PATH`) | `$NODE_BIN/node -p process.versions.node`, `$NODE_BIN/npm` is executable |
| curl, ss (iproute2), setsid (util-linux) | `command -v curl ss setsid` |

`npm ci` needs the network or a warm npm cache.

## Trial notes

None: the trial runs everything here. There's no Docker and no shared service, and the install takes about a second with
the npm cache.
