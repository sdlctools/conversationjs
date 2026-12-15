# conversationjs's stack

Pattern: vite-spa, plus a core build before the dev server, an opt-in sessions mode (`CONVERSATIONJS_SESSIONS=1` on
`start`), and a session-logs scratch folder for each instance.
Written by /stack:build on 2026-12-15 from `stack.d/STACK.md` at `853a59c`, regenerating the contract-1 stack (jst-stack,
2026-11-29) under the stack contract, version 3. The human's answers: run the trial (yes). The survey's decisions (in
`STACK.md`): one service, the site, on its own port with no database; sessions mode is opt-in and reads only the
instance's scratch folder; the default instance ranges. CVJ-106 (2026-12-15) made the sessions switch the app's own
`CONVERSATIONJS_SESSIONS`, read from the environment, in place of `--sessions` and `STACK_SESSIONS`: the contract's
rule for a stack's own switches.

| File | What it holds |
|---|---|
| `../stack` | the verbs, each a list of named steps, with the main checkout and instance N side by side; `update`'s hooks |
| `resources.conf` | the host resources: the name prefix, the four instance ranges, the port block, and the project's own keys (`MAIN_WEB_PORT`, `PROJECTS_DIR_BASE`) |
| `STACK.md` | the survey's document: what the app is, what each copy gets, and its `Members:` line (`none`: a single repo) |
| `lib.sh` | generic helpers, the vite-spa example's: `step`, `read_conf`, the ranges' check, the owner record, `--instance auto`'s numbers, the members, services by PID file, ports, HTTP waits |
| `main.sh` | the main checkout's verbs, `clone`, `discard` and `update`, generic (the example's, unchanged) |

## Services

| Service | Runs | Main checkout | Instance N | Ready when |
|---|---|---|---|---|
| core build | `npm run build -w @conversationjs/core`, on every `start`, before the site | the same | the same | exit 0 |
| web (the site) | `npm run dev -w @conversationjs/example-react -- --host 127.0.0.1 --port <port> --strictPort` (`dev:sessions` with `CONVERSATIONJS_SESSIONS=1`) | `MAIN_WEB_PORT` (5180) | `PORT_BASE + (N - 1) × PORTS_PER_INSTANCE` (23136 + N − 1) | `GET /` → 200 |

The flags go through the workspace script: the root's `npm run dev -- --port` doesn't pass them on to Vite.
`--strictPort` makes a taken port fail instead of moving to the next one, which `vite.config.ts` would otherwise allow.

**Switch:** `CONVERSATIONJS_SESSIONS` in `start`'s environment, the app's own switch, read as the app reads it
(`sessionsOptedIn` in `packages/server/src/server.ts`): `1`, `true` or `yes`, in any case, runs `dev:sessions`; unset or
anything else runs plain `dev`, which reads nothing. The default is off. A host that starts an instance with the
contract's verbs passes it as a variable (`CONVERSATIONJS_SESSIONS=1 ./stack start --instance auto --kind issue`); there
is no flag. Only `start` reads it. The stack decides the mode once, then starts Vite with `CONVERSATIONJS_SESSIONS` and
`USE_DIST` unset, so the script alone carries the mode. `start` logs the mode it chose, and `status` reports the mode
the server was started in (`plain` or `sessions`). To switch modes, `stop`, then `start`.

**`update`** (the main checkout): restarts the site only for a new `package.json` or `package-lock.json` (after
`npm ci`) or a change under `packages/core/` (core is rebuilt: the server plugin loads it from `dist`). Vite reloads
the rest itself. The restart keeps the mode the site ran in. A dev server holds no work, so it is never busy; there is
no data to migrate.

## What an instance shares and what it gets

| Asset | Shared or isolated | Why | How |
|---|---|---|---|
| the site's port | isolated | two dev servers can't bind one port. Vite's HMR shares the HTTP port | the instance's one port, 23136-23167, clear of 4173, 4777, 5173, 5180 and 5181 |
| the bind address | the same `127.0.0.1` | the server's access check accepts only local Host and Origin headers | `--host 127.0.0.1` |
| the session-logs folder | isolated | the consent rule: never `~/.claude/projects`. The simulator always writes `simulated-1`, so two instances would collide | `CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects-<N>`, created on `start` and exported in both modes, removed by `teardown` |
| `node_modules` | isolated | a branch can change the lockfile, and the workspace links must point into the checkout | `npm ci` when it's missing or `package-lock.json` changed since the last install (a stamp in `node_modules`). The main checkout installs only when it has none |
| `packages/core/dist` | isolated | the site's config needs it at load time, and the plugin should see the branch's core | rebuilt on every `start` |
| other `dist` folders, `examples/react-demo/dist` | absent | the site runs against sources (Vite aliases) | built only by `check:packages`, `build:static` and CI |
| `~/.claude/projects`, `~/.claude/sessions/` | never read | the consent rule. `sessions/*.key` holds a credential | the stack refuses a session-logs folder under `~/.claude` |
| browser storage | isolated in practice | each port is its own origin | nothing to do |

The main checkout's PID files and logs are in `~/.local/state/cvj/main`. An instance's are in its home
(`STACK_INSTANCE_HOME`, else `~/.local/state/cvj/iN`, with its `owner` file). `teardown` removes all of it except the
logs, plus the instance's `/tmp/cvj-projects-<N>`, and frees N. In the main checkout the session-logs folder is
`CONVERSATIONJS_PROJECTS_DIR` when set, else `/tmp/cvj-projects` (the simulator's default).

An issue's worktree: `./stack start --instance auto --kind issue` (it takes the lowest free N of `ISSUE_RANGE` and
records it), `./stack status --instance auto`, and `./stack stop --instance auto && ./stack teardown --instance auto`
before the worktree is removed. jira-sdlc's former hooks, `.jst/bootstrap.sh` and `.jst/teardown.sh`, did this with
the executor's claims; their work is in `./stack` now, and the files are the host's to remove.

## Seed data

None. In sessions mode a QA run fills the instance's folder by hand:
`node scripts/simulate-session.mjs --dir /tmp/cvj-projects-<N> --loop`.

## Ignored files the app needs

None. The app reads only `CONVERSATIONJS_SESSIONS` (which `start` reads as its switch), `CONVERSATIONJS_PROJECTS_DIR`
and `USE_DIST` (and `VITE_SITE_URL`, `DEPLOY_TARGET` for the deployed build), with no secrets.
`.jst/jira-sdlc-tools.local.env` belongs to jira-sdlc and is
never copied, and nothing under `examples/private/` (real logs) ever is.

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

None: the trial runs everything here. There's no Docker and no shared service.
