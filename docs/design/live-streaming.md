# Live conversation streaming: design

2026-11-29 · **proposed**, nothing built yet · board: CVJ-22 (this design), CVJ-23…CVJ-25 (the phases)

## The goal

Watch a Claude Code conversation in the browser **while it happens**: the session that is running now in
`~/.claude/projects`, replayed as the terminal, its stats (context, token counter, cost) moving with it, its
sub-agents' work under the calls that started them. And see **which** sessions are running, as they start and stop.

**Not goals (for now):** controlling a session (sending prompts, approving tools); hosting other people's sessions; a
cloud service. Read-only, local first.

## What exists, and why it isn't the long-term answer

The first version shipped a working prototype: `core/node` (`tailFile`, an SSE `/stream` endpoint, `findSessions`,
the opt-in Vite plugin, a CLI), `fromEventSource` in the browser, and a player that follows a growing log. It works,
and this session was watched live through it. It doesn't scale past that demo:

| Prototype | Problem |
| -- | -- |
| Every SSE connection starts its own file tail | N viewers × M sessions = N×M watchers on the same files |
| Every connect resends the whole file | This session's log is **12.3 MB**; a reconnect, a second tab, a refresh: 12 MB each, then parsed whole |
| "Running" is guessed from the file's mtime | A session thinking for two minutes looks dead; a finished one written a minute ago looks alive |
| The session list is pulled (`GET /sessions`) | Nothing tells the page a session started or ended |
| Sub-agents are ignored | Their work lives in other files (below); a live session's sub-agents are invisible |
| One SSE connection per session | Browsers allow **6** HTTP/1.1 connections per origin: a dashboard of 6 sessions starves the page |
| Ad-hoc events (`history`, `append`, …), no version | No way to evolve the wire format without breaking clients |
| Consent is an env var; trust is "the Host header says localhost" | Fine on one laptop; nothing to build remote viewing (another station) on |
| Node code lives in `@conversationjs/core/node` | The browser package carries the server; the server can't take dependencies |

## Facts it rests on (verified on this machine, 2026-11-29, Claude Code 2.1.332)

1. **A file is a session.** `~/.claude/projects/<project>/<sessionId>.jsonl`; 703 of 706 files hold exactly one
   `sessionId`, their name. Resume appends to the same file. Append-only JSONL, one record per line; a reader can see
   half a line.
2. **Claude Code keeps a registry of its running processes**: `~/.claude/sessions/<pid>.json` with `sessionId`,
   `cwd`, `startedAt`, `procStart`, `kind` (`interactive`, …), `entrypoint`, `version`. With a liveness check on the pid
   (and `procStart`, against pid reuse) it says *exactly* which sessions are running. **Undocumented**: a best-effort
   signal with the mtime as the fallback. The `.key` files beside them hold a peer token, a credential: **never read**.
3. **Sub-agents** write `<project>/<sessionId>/subagents/agent-<agentId>.jsonl`, records `isSidechain: true` with
   their `agentId`, and a `agent-<agentId>.meta.json` whose `toolUseId` is the parent's `Agent` call, with
   `description` and `finished`. Large tool outputs go to `<project>/<sessionId>/tool-results/`.
4. **Cadence:** bursts, a median 0.24 s between records, and gaps of minutes while the model thinks.
5. **Size:** long sessions reach 5–15 MB; single lines can be hundreds of KB (tool results, images in base64).

## The architecture

```
 ~/.claude ─────────────┐
   projects/…/*.jsonl   │      @conversationjs/server (Node)                         browser (@conversationjs/core)
   …/subagents/*        │  ┌───────────────────────────────────────────────┐
   sessions/<pid>.json  ├─►│ ClaudeHome      the on-disk layout, and only it│
                        │  │   │                                            │
                        │  │ Catalog         sessions + state, live          │   TranscriptClient
                        │  │   │  (registry + pid liveness, dir watch, mtime)│   ├ sessions(): live list
                        │  │ Hub             one Tail per file, fanned out   │   ├ open(id, {from}) → TranscriptSource
                        │  │   │  turn index (byte offset of each prompt)    │   └ reconnects, resumes by token
                        │  │ Protocol v1     typed messages, resume tokens   │          │
                        │  │   │                                            │   Player / StatsTracker (unchanged)
                        │  │ Transports      WebSocket (multiplexed)  ◄──────┼──────────┘
                        │  │                 SSE (one session, embeds/curl)  │   React: useLiveSessions(), useLiveSession()
                        │  │                 HTTP (catalog, raw file + Range)│
                        │  │ Access          consent, token, Host/Origin     │
                        │  └───────────────────────────────────────────────┘
```

### ClaudeHome: the only module that knows Claude Code's layout

Everything about paths (`projects/`, `sessions/`, `subagents/`, `tool-results/`), the registry's fields and the
project-folder naming lives here, behind an interface (`listSessions`, `watch`, `runningSessions`, `subagentsOf`,
`openLog`). When Claude Code changes its layout, one module changes. A second adapter (Codex's logs, a remote
station's mirror) would implement the same interface.

### Catalog: which sessions exist, and which are running

Built from a directory watch on `projects/` (new files, growth) and the registry (`sessions/*.json` appearing and
disappearing, each pid checked for life). Each entry: `id`, `project`, `cwd`, `title`, `size`, `mtime`,
`state: running | recent | idle`, `subagents`. `running` comes from the registry; `recent` (written in the last few
minutes) is the fallback when the registry is absent or unreadable. Changes are pushed: `session-added`,
`session-changed` (size, state, title), `session-removed`. It never reads a log's body except its head and tail for the
title and `cwd`, as `findSessions` does now.

### Hub: one tail per file, any number of readers

- **One `Tail` per file**, reference-counted: started by the first subscriber, stopped a short grace period after the
  last leaves. Line-aligned reads (as `tailFile` does now), `fs.watch` as the trigger and `stat` as the truth.
- **Generation:** the file's inode and creation time. A file truncated or replaced (rare) gets a new generation, and
  subscribers receive `reset`, not corrupted appends.
- **Turn index:** as lines pass, the Hub records the byte offset of every prompt record (it already has the parser:
  `@conversationjs/core` runs in Node). That makes `from: { turns: -1 }` ("the last turn, then live") a seek, not a
  12 MB download. It is built once per file and kept while the file is tailed.
- **Sub-agents:** a subscription can include them; the Hub tails `subagents/agent-*.jsonl` as they appear and tags
  their messages with the `toolUseId` from their `meta.json`, so the browser can draw a sub-agent under its call.
- **Back-pressure:** a slow client gets its messages queued to a bound; past it, it is told `lagged` and resumes from
  its last acknowledged offset rather than the server buffering without limit.

### Protocol v1: what crosses the wire

The server sends **log lines, not parsed events**. Parsing stays in one place, the browser's core, which the player and
the stats already use. The server parses only to index turns. A message is JSON:

| Message | Direction | Fields |
| -- | -- | -- |
| `hello` | server → | `protocol: 1`, `server` version, capabilities |
| `catalog` / `session-added` / `-changed` / `-removed` | server → | the Catalog's entries |
| `subscribe` | → server | `session`, `from` (`{ offset, generation }` \| `{ turns: -N }` \| `"start"` \| `"end"`), `subagents: bool` |
| `unsubscribe` | → server | `session` |
| `lines` | server → | `session`, `agent?` (`toolUseId`), `text` (whole lines), `offset` (end byte), `generation`, `history: bool` |
| `history-end` | server → | `session`: what was there at subscribe time has been sent |
| `reset` | server → | `session`: the file was replaced; start over |
| `lagged` | server → | `session`, `offset`: re-subscribe from here |
| `error` | server → | `code`, `message` |

The **resume token** is `{ generation, offset }`: a client that lost its connection (a sleeping tab, a server
restart) re-subscribes from where it stopped and receives only what it missed. `protocol` is negotiated in `hello`. A
change that isn't backward compatible is v2, and the server can speak both.

### Transports: one protocol, three ways in

- **WebSocket, multiplexed (the viewer's):** one connection carries the catalog and any number of subscriptions. This
  avoids the 6-connection limit and allows subscribe/unsubscribe without reconnecting. Node has no built-in
  WebSocket *server*, so the server package depends on [`ws`](https://github.com/websockets/ws), the standard one.
- **SSE, one session (embedding, curl):** `GET /v1/sessions/:id/stream?from=…`, the same messages as SSE events,
  `Last-Event-ID` = the resume token. For a page that shows one session, or a script.
- **HTTP:** `GET /v1/sessions` (the catalog), `GET /v1/sessions/:id/log` (the raw file, `Range` supported, for a
  finished session or a full download).

All three are thin adapters over the Hub and Catalog; none holds state of its own.

### Access: consent, scope, trust

Logs hold everything a session saw: code, paths, anything pasted, sometimes secrets. Long term, the rules are:

- **Consent is an act:** the server reads nothing until it is started (`conversationjs serve`, or the Vite plugin
  with the opt-in, as today). It prints what it serves and to whom.
- **Scope:** by default every project; `--project <dir>` (repeatable) narrows it. Paths never cross the wire.
- **Loopback by default**, with Host and Origin checks (DNS rebinding) as now.
- **A token for anything beyond that:** at start the server makes a random token and prints a URL carrying it (as
  Jupyter does). The viewer exchanges it for an `HttpOnly` cookie, and scripts send it as a header. That is what makes a
  non-loopback bind possible at all (`--host 0.0.0.0` refuses to start without it), and with it, remote viewing.
- **Remote stations** (another machine's sessions): through an SSH tunnel to its loopback server first, which needs no
  new trust. A relay or direct exposure only later, with TLS, and only if needed.
- **Redaction hook:** a server-side filter over lines (drop tool results, mask patterns) for sharing a view with
  someone who shouldn't see everything. Off by default; the protocol carries lines either way.

### The browser side

- `TranscriptClient` (in `@conversationjs/core`, isomorphic): connects, negotiates `hello`, keeps the catalog as an
  observable list, and `open(session, { from, subagents })` returns a **`TranscriptSource`**. That is the interface
  the player and the stats already take, so neither changes. It reconnects with backoff and resumes by token.
- React: `useLiveSessions(client)` (the list, live, with `running` badges) and `useLiveSession(client, id, options)`,
  which feeds `useTranscriptPlayer` and the stats.
- `fromEventSource` stays for the SSE transport.

### Packaging

- **New package `@conversationjs/server`** (Node ≥ 20.19, ESM): ClaudeHome, Catalog, Hub, transports, access, the
  CLI (`conversationjs serve`), and the Vite plugin and connect middleware as embeddings. It depends on `ws` and on
  `@conversationjs/core` (the parser, for the turn index).
- **`@conversationjs/core` becomes browser-pure again:** `core/node` moves to the server package. Nothing is published
  yet, so the move costs no one anything. The protocol's types live in core, shared by both sides.
- **Later, a viewer app** (the example app, grown up) that `conversationjs serve` can serve, so
  `npx @conversationjs/server` opens a live dashboard with nothing else installed.

## Decisions, and what was weighed

| Decision | Instead of | Why |
| -- | -- | -- |
| Lines on the wire, parsed in the browser | Parsing on the server and sending events | One parser, already tested on 873 logs; the server stays cheap and format-agnostic; the browser needs the records for the stats anyway |
| WebSocket for the viewer, SSE kept | SSE only | One multiplexed connection; subscriptions change without reconnecting; no 6-connection ceiling. SSE stays for the simple, curl-able case |
| The registry for "running", mtime as fallback | mtime only | Exact; a thinking session isn't "dead". Undocumented, hence the fallback and an adapter around it |
| One tail per file in a Hub | A tail per connection | Viewers cost nothing extra; one place for generations, the turn index and back-pressure |
| A turn index, `from: { turns: -N }` | Sending the history whole | 12 MB per reconnect is the main cost today; a seek replaces it |
| A separate server package | Growing `core/node` | The browser package shouldn't carry a server; the server can take `ws` |
| Node | A Go/Rust daemon | It reuses the parser, ships through npm with the rest, and the load (a few files, a few viewers) doesn't need more |

## Failure modes, and what happens

| Case | Behaviour |
| -- | -- |
| A half-written last line | Held until its newline (as now) |
| The file truncated or replaced | New generation → `reset` → the client starts over |
| The file deleted | `session-removed`; open subscriptions get `error: gone` |
| Claude Code crashes | Its registry entry stays, but the pid is dead (or reused: `procStart` differs) → `idle` |
| The registry missing or changed shape | ClaudeHome falls back to mtime; the Catalog marks `state` as estimated |
| The tab sleeps, the network drops | Reconnect with backoff, re-subscribe from the resume token: only the missed lines |
| The server restarts | Same: tokens stay valid while the file's generation is unchanged |
| A slow viewer | Bounded queue → `lagged` → it resumes from its offset |
| A huge line (an image, a big tool result) | Sent whole (lines are atomic); a size cap per message is a server option, and the line is replaced by a placeholder record over it |

## The phases

1. **CVJ-23 · Foundation:** the `@conversationjs/server` package (core/node moved into it), ClaudeHome with the
   registry, the Catalog, the Hub, protocol v1 over WebSocket and SSE, `TranscriptClient`, `useLiveSessions`, and
   `useLiveSession`. The demo's session list becomes live, with `running` badges. Tests against temporary directories
   that mimic Claude Code's layout, including a fake registry.
2. **CVJ-24 · Efficient and complete:** the turn index and `from: { turns: -N }`, resume tokens across reconnects
   and restarts, back-pressure, compression, and sub-agents streamed and drawn under their calls (with CVJ-19's
   stats).
3. **CVJ-25 · Beyond this laptop:** token access and the non-loopback bind, remote stations through SSH tunnels, the
   redaction hook, and the viewer app served by `conversationjs serve`.

Each phase ends usable. Phase 1 alone replaces the prototype for one machine.

## Open questions

1. **The `ws` dependency** in the server package (the browser and core stay dependency-free). *Suggested: yes.*
2. **Remote viewing** (jira-sdlc's other stations, PC2, the hub) in the near term, or later? It decides whether
   phase 3's token access moves up. *Suggested: later; SSH tunnels cover it meanwhile.*
3. **Reading the registry** (`~/.claude/sessions/*.json`, undocumented), with mtime as the fallback. *Suggested: yes;
   never the `.key` files.*
4. **Moving `core/node` into a new package now**, before anything is published. *Suggested: yes; it only gets
   costlier later.*
