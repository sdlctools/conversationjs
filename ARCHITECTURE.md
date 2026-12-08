# Architecture

conversationjs turns **Claude Code session logs** (`~/.claude/projects/<project>/<session>.jsonl`) into a **live
terminal in the browser**. The terminal can replay a finished session, or follow one while Claude Code is still writing
it. Alongside it come the session's **figures**: tokens, cost, the context window and Claude Code's own token counter.

![The example app following a live session: the transcript, an Explore sub-agent's calls under its call, the spinner, Claude Code's token counter, the live session list and the stats](docs/images/live-view.jpg)

_The example app following a (simulated) running session. An `Explore` sub-agent's tool calls appear under its call as
its own log is written. The bottom right shows Claude Code's token counter. The list on the right is pushed live, with
each session's state._

This document describes the system **as built** (2026-11-29, branch `feature/live-streaming`). The reasons behind the
decisions are in [`docs/DESIGN.md`](docs/DESIGN.md) and [`docs/design/live-streaming.md`](docs/design/live-streaming.md).

---

## 1. The packages

```mermaid
flowchart LR
    subgraph disk["This machine"]
        CC["Claude Code"] -- appends --> LOGS[("~/.claude/projects<br/>session logs (JSONL)<br/>+ sub-agents' logs")]
    end

    subgraph server["@conversationjs/server · Node"]
        S["ClaudeHome → Catalog → Hub<br/>protocol v1 over WebSocket · SSE · HTTP<br/>CLI · Vite plugin"]
    end

    subgraph core["@conversationjs/core · browser + Node, no dependencies"]
        C["parser · player · tool presenters<br/>stats · pricing · sources<br/>protocol types · TranscriptClient"]
    end

    subgraph react["@conversationjs/react"]
        R["hooks · Terminal · TranscriptPlayer<br/>styles.css"]
    end

    subgraph element["@conversationjs/element"]
        E["&lt;conversation-player&gt;<br/>TerminalView · Playback"]
    end

    APP["your app<br/>(examples/react-demo)"]

    LOGS -- read, tailed --> S
    S -- uses the parser --> C
    S <-- "WebSocket / SSE" --> C
    C --> R --> APP
    C --> E --> APP
    LOGS -. "or: a file, a URL, a pasted log" .-> C
```

| Package                   | Runs in        | Depends on                                     | What it is                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------- | -------------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@conversationjs/core`    | browser, Node  | nothing                                        | Everything that understands a log: parsing, playback, presentation, stats, prices, sources, the wire protocol and its client                                                                                                                                                                                                                                                                                      |
| `@conversationjs/react`   | browser        | core, React ≥ 18 (peer)                        | Hooks and components that drive core and draw its frames                                                                                                                                                                                                                                                                                                                                                          |
| `@conversationjs/server`  | Node ≥ 24      | core, [`ws`](https://github.com/websockets/ws) | Finds sessions on disk, knows what each is doing, and streams them live                                                                                                                                                                                                                                                                                                                                           |
| `@conversationjs/redact`  | browser, Node  | nothing                                        | A log made safe to share: secrets masked as `[redacted: <rule> N]`, and optionally emails, home folders, what the player never reads, thinking, images and tool output taken out (library, `redactInWorker`, `conversationjs-redact`); a step before uploading, used by nothing else                                                                                                                              |
| `@conversationjs/export`  | browser, Node  | core, bidi-js, opentype.js, harfbuzzjs, gifenc | A session as an animated GIF: layout on a grid of cells (Unicode, bidi, `dir`, Arabic), the glyph-atlas and canvas renderers, the encoder; `exportGif` in Web Workers and `conversationjs-export` in worker threads ([design](docs/design/export.md))                                                                                                                                                             |
| `@conversationjs/element` | browser        | core                                           | `<conversation-player>`, a Web Component for any framework or plain HTML: a plain-DOM terminal (`TerminalView`, held to the React `Terminal`'s DOM by a test) and `Playback`; `/react` types it for React 19; `/code` writes HTML, React 19, Vue, Angular and Svelte ([design](docs/design/web-component.md))                                                                                                     |
| `examples/react-demo`     | browser + Vite | core, react, element, server, export, redact   | The site (conversationjs.dev): the player (sample, files, URLs, your sessions live, opt-in), Export GIF, Redact, Get the code (HTML, React with the component or the element, Vue, Angular, Svelte; a player drawn from the options, and a Live preview link to play.conversationjs.dev, a repository of its own, which runs the code), the blog (MDX) and Publish a skill; MUI, react-router, pre-rendered pages |

All the packages are ESM only, typed, built with tsdown, and checked with publint and are-the-types-wrong
(section 9).

```
packages/
  core/src     parser.ts player.ts tools.ts text.ts stats.ts pricing.ts sources.ts script.ts protocol.ts client.ts types.ts theme.ts terminal.css
  react/src    useTranscriptPlayer.ts Terminal.tsx TranscriptPlayer.tsx useFollowOutput.ts useConversationStats.ts useLive.ts
               defaults.ts code/ (reactCode, the layout printer)
  server/src   claude-home.ts log-info.ts catalog.ts tail.ts turn-index.ts hub.ts flow.ts access.ts http.ts websocket.ts server.ts cli.ts
  redact/src   rules.ts redactor.ts viewable.ts drops.ts browser/ (redactInWorker, handler, worker) cli.ts bin.ts
  export/src   layout.ts frames.ts gif.ts fonts.ts text/ (clusters, bidi, arabic) render/ (atlas, canvas, raster, palette, shaper)
  element/src  element.ts playback.ts render/ (terminal-view, lines, follow, dom) code/ (elementCode) class.ts react.ts
               browser/ (export, handler, worker) node/cli.ts bin.ts; export/fonts: the bundled fonts and their licences
examples/react-demo   routes.tsx main.tsx entry-server.tsx staticPages.ts shell/ (layout, theme) PlayerPage.tsx StatsPanel.tsx
                      ExportPage.tsx redact/ (RedactPage, FindingsTable, options) CodePage.tsx code/ (OptionsPreview, PreviewTransport, bridge, CodeEditor, liveLink)
                      views/blog/ (registry, screens, embeds; articles/*.mdx) views/main/ (head, page title) design-system/
                      plugins/ (the blog's manifest and MDX, the agent files) scripts/ (prerender, dist checks) public/ (the sample logs)
scripts/              make-fixture.mjs (the sample), simulate-session.mjs (a live session, written line by line),
                      make-skill-example.mjs (the skill page template's example conversation),
                      make-redact-sample.mjs (the Redact page's sample, with planted fake secrets)
fixtures/             sample-session.jsonl (made up, in Claude Code's exact format)
docs/                 DESIGN.md, design/ (live-streaming, redaction, redaction-page, export, react-code, web-component, skill-page,
                      blog, live-code-preview),
                      how-to/ (each task in the README's table, on your machine and online), guides/arabic.md, images/ (the GIF export article is the blog's: views/blog/articles/inside-conversationjs)
AGENTS.md, CLAUDE.md  instructions for coding agents working on this repository (CLAUDE.md imports AGENTS.md)
KANBAN.jsonl          the project board, one card per line
```

---

## 2. The pipeline: from log lines to a terminal

Everything rests on three layers of data, each produced from the one before.

```mermaid
flowchart LR
    T["JSONL text<br/>(any chunks)"] --> P["TranscriptParser"]
    P --> E["events<br/>prompt · text · thinking · tool(+result, +sub-agent)<br/>command · interrupt · turn-end · compact · error"]
    E --> PL["Player<br/>(phases on a clock)"]
    PL --> F["Frame<br/>committed lines · transient lines<br/>status · prompt input · token counter"]
    F --> TERM["Terminal (React)"]
    P -- "every record (onRecord)" --> ST["StatsTracker"]
    ST --> FIG["ConversationStats<br/>+ at(ts)"]
    TOOLS["tool presenters"] -.-> PL
    PRICES["pricing"] -.-> ST
```

| Layer            | Type              | Produced by                       | Notes                                                                                                    |
| ---------------- | ----------------- | --------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Records          | `RawRecord`       | `JSON.parse` of one line          | Claude Code's own shapes; only the fields read are typed                                                 |
| Events           | `TranscriptEvent` | `TranscriptParser`                | What happened, normalised. A tool event is **updated** when its result (or its sub-agent's work) arrives |
| Lines and frames | `Line`, `Frame`   | `Player` with the tool presenters | What a terminal shows at a moment. Committed lines never change, so a renderer can memoise them          |

### 2.1 The parser (`core/src/parser.ts`)

It takes text in any chunks, with a partial line held per log, so the main log and its sub-agents' logs can
interleave. It deduplicates by `uuid` and turns records into events:

- **An assistant message is logged one content block per line**, all sharing `message.id`. Each block becomes an event,
  and the message's token figures go on its first event (`outputTokens`, and `totalTokens`, which is Claude Code's
  counter).
- **A tool's result arrives later** on a `user` record. It is attached to the tool's event, which is reported as
  _updated_.
- **`classifyUserRecord()`** is the one place that tells a **prompt** (where a turn starts) from tool results, slash
  commands and their output, interruptions and harness noise (`isMeta`, `<system-reminder>`, hook output). The parser
  uses it, and so does the server's turn index (section 6.4).
- **Sub-agents** (`isSidechain` in a session log, `parent_tool_use_id` in `claude -p` stream-json) produce no events of
  their own. Their activity (tool calls, tokens, times) is gathered onto the `Agent` call that started them. The link
  comes from the server's tag (the agent's `.meta.json`), or from the call's result naming the `agentId`.
- **A turn ends** at any of these:

    | Signal                                                        | Where it appears                                                                                                                     |
    | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
    | `system/turn_duration`                                        | interactive sessions (it carries the duration)                                                                                       |
    | any record after an `end_turn` message                        | headless runs (`claude -p`) never write `turn_duration`; nothing ever comes between one message's blocks (checked on 3,900 messages) |
    | an interruption, a slash command, compaction, the next prompt | everywhere                                                                                                                           |
    | the end of the log                                            | a finished file                                                                                                                      |

### 2.2 The player (`core/src/player.ts`)

The player turns events into **phases** with lengths in milliseconds, and moves a cursor through them as
`advance(dt)` is called. A finished phase **commits** its lines.

```mermaid
stateDiagram-v2
    direction LR
    [*] --> hold: first event
    hold --> type: a prompt
    type --> think: Enter (the turn starts)
    think --> stream: text / thinking
    think --> run: a tool call
    stream --> settle
    run --> settle: result logged
    run --> run: blocked, no result yet (live)
    settle --> stream
    settle --> run
    settle --> commit: turn-end / interrupt / command
    commit --> rest: turn-end ("Churned for 54s")
    rest --> type: next prompt
    rest --> end: the log ended
    end --> hold: loop
```

The same player replays a finished log or follows a growing one:

- A `run` phase whose tool has no result yet **blocks**. The call blinks until the result is logged, or the log ends.
- At the head of a live log the player **waits**, the spinner going, the counter counting real time.
- When the log runs ahead of playback (a burst of records, a long history), the rate rises to stay within `maxLag`.
- History can be animated, shown at once, or animated only for its last N turns.
- Blinking, the spinner and the waiting counter run on wall time, so they look the same at any speed.

It also keeps Claude Code's **token counter** (`frame.tokens`, updated as each message finishes playing),
`playbackTs` (the moment on screen) and, optionally, a `StatsTracker` (`stats: true`).

**Search** (`core/src/search.ts`) can't read the frame, which holds only what has played. The lines a phase commits
come from one pure function, `phaseLines()`, which both `commit()` and `player.settledLines()` read: every line the
replay settles, with its index in `frame.committed` and the position where it settles. It stops at a tool still
waiting for its result. `TranscriptSearch` matches over it (Messages or Everything, collapsed blocks searched in full
when they can expand), and `markLine()` splits a line's spans at the matches for both renderers. Design:
[`docs/design/player-controls.md`](docs/design/player-controls.md).

### 2.3 Presentation (`tools.ts`, `text.ts`)

**Tool presenters** draw each tool the way Claude Code does: `Update(file)` with a numbered diff, `Bash(cmd)` with
its output, `Search(pattern: …)`, and MCP tools as `server - tool (MCP)`. The `Agent` presenter shows a sub-agent's
last three calls while it runs, then "Done (N tool uses · tokens · time)".

Output is **short by default** ("… +N lines (ctrl+o to expand)"). A tool call's lines share a `block` id, and its
header carries a lazy `expand()` that builds the full lines (the whole command, every output line, what a Read read)
only when asked. Presenters can be replaced per tool, and tools hidden. `text.ts` handles light Markdown, streaming
reveal, and the duration, token and size formats.

### 2.4 Stats and prices (`stats.ts`, `pricing.ts`)

A `StatsTracker` reads the same records (through its own parser's `onRecord` hook) and keeps running totals:

| Figure                                                | How                                                                                                                                                                                                       |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Requests                                              | One per `message.id`; a repeated message replaces what its earlier copy counted                                                                                                                           |
| Context                                               | A request's whole prompt: input + cache read + cache write                                                                                                                                                |
| Claude Code's counter                                 | Context + the reply's output (exactly Claude Code's bottom-right number)                                                                                                                                  |
| Cost                                                  | API-equivalent, from `DEFAULT_PRICES` (the official pricing page, read 2026-11-29): Haiku 5.5's prompt-length tiers, fast mode ×2, US-only ×1.1, web search. A model without prices has no cost, never $0 |
| Cache                                                 | Hit rate; a **miss** is a request that read less than half the previous context from the cache; `warmUntil`                                                                                               |
| Per turn, per model, tools, compactions, plan windows | From the same stream of records                                                                                                                                                                           |

It works in two ways: `computeStats(jsonl)` for a whole log, or `snapshot()`, `subscribe()` and **`at(ts)`** (a binary
search over per-request running totals) while a log grows.

Two findings shaped it, both measured on real logs:

- In `claude -p` stream-json, per-message usage is a **start-of-message snapshot**: output is about 1.6% of the real
  count. A stream's cost therefore comes from its final `result` totals (`cost.basis: 'reported'`).
- Older logs don't split cache writes into 5-minute and 1-hour. Claude Code bills those at the **1-hour** rate, and so
  does this module.

Checked against Claude Code's own figures: pricing its token totals with this table reproduces its cost exactly for all
133 run streams, and within 0.2% for session logs.

### 2.5 Sources (`sources.ts`)

A **`TranscriptSource`** pushes text into a **`TranscriptSink`**. Each write may be marked `history`, or tagged with a
sub-agent's `agent`. A sink can also be told what a history skipped (`info`). The player, the stats tracker and the
React hooks all take sources:

| Source                      | For                                                                               |
| --------------------------- | --------------------------------------------------------------------------------- |
| `fromText`, `fromRecords`   | a log in hand, a scripted session                                                 |
| `fromFile`                  | a picked or dropped file, read once                                               |
| `fromFileHandle`            | a local file **followed as it grows** (File System Access API, Chromium)          |
| `fromUrl`                   | a URL, streamed while it downloads, and optionally followed with `Range` requests |
| `fromEventSource`           | one session from the server over SSE                                              |
| `TranscriptClient.open(id)` | sessions from the server over one WebSocket (section 5)                           |

`scriptToLogs` and `scriptToJsonl` write **scripted sessions** in Claude Code's exact format, sub-agents included.
They produce the sample fixture, the tests' data and the live simulator.

---

## 3. React (`@conversationjs/react`)

```mermaid
flowchart TB
    SRC["source<br/>(useMemo)"] --> UTP["useTranscriptPlayer(source, options)"]
    UTP -- "requestAnimationFrame<br/>advance(dt); re-render only when frame.key changes" --> FR["frame, controls,<br/>stats.now / stats.total, skipped"]
    FR --> TERM["Terminal"]
    TERM --> LV["LineView (memo per line)"]
    TERM --> FO["useFollowOutput<br/>(scroll like a terminal)"]
    TERM --> EXP["click / Ctrl+O<br/>expand tool calls"]
    UTC["useTranscriptClient(url)"] --> ULS["useLiveSessions(client)<br/>(useSyncExternalStore)"]
    UTC --> ULSN["useLiveSession(client, id, { from, subagents })"]
    ULSN --> SRC
    UCS["useConversationStats(source)<br/>(no replay; batched per frame)"]
```

- **`useTranscriptPlayer`** owns a `Player`, drives it with `requestAnimationFrame`, and sets React state only when
  `frame.key` changes: up to the spinner's ~8 fps while working, almost never while waiting. A new source (by
  identity), or a change to options that shape the timeline, starts a new player. Speed applies in place. Under
  `prefers-reduced-motion` it starts paused, showing what has been read so far.
- **`Terminal`** is purely presentational. It draws a transcript, then pins the status line, a gap row (with Claude
  Code's token counter at its right) and the prompt box below it, so the prompt never moves. Committed lines are
  memoised. The moving screen is `aria-hidden`; screen readers get the settled transcript as a list.
- **Expanding:** a click on a tool call (or its "… +N lines") swaps in its `expand()` lines. Ctrl+O toggles all of
  them; the browser's own Ctrl+O is taken over only while the terminal has focus.
- **The controls** (`showControls`): a ⋯ button beside play/pause opens `ControlsBar` as the `Terminal`'s `toolbar`,
  for now search. `useTranscriptSearch` holds its state over core's `TranscriptSearch`; going to a match pauses, and
  seeks only when the match isn't drawn. The `Terminal`'s `search` prop draws the marks and reveals a match (its block
  opened, the transcript scrolled to it without moving the page, `useFollowOutput` told to `leave()`).
- **Theming** is a stylesheet (`@conversationjs/react/styles.css`) with `--cvj-*` custom properties, dark and light.
  Its source is core's `terminal.css` (`@conversationjs/core/terminal.css`), shared with the Web Component; react's
  build copies it.
  The bundle starts with `'use client'`.
- **The code generator** (`@conversationjs/react/code`, `reactCode()`) writes the React code that shows a session:
  `TranscriptPlayer`, the hook with a `Terminal`, or a live session, the log by `fromUrl` or a bundled import. It reads
  the components' defaults (`TERMINAL_DEFAULTS`, core's `PLAYER_DEFAULTS`) to write only what differs, and lays the
  code out as Prettier does (a small group/indent printer in `code/layout.ts`). It's a second entry with no React and
  no `'use client'`. Design: [`docs/design/react-code.md`](docs/design/react-code.md).

### Scrolling like a terminal (`useFollowOutput`)

```mermaid
stateDiagram-v2
    direction LR
    following --> held: wheel up / PageUp / ↑ / Home / touch drag / scrollbar drag
    held --> following: scrolled back to the bottom
    held --> following: restart or seek back
    following --> following: output arrives (stay at the bottom)
    held --> held: output arrives (stay put)
```

It lets go on the reader's input, not on scroll events, which arrive after a render could already have snapped the reader back down.

---

### The Web Component (`@conversationjs/element`)

`<conversation-player>` is the same player for everything that isn't React (and for React 19): a custom element with
a shadow root that adopts core's `terminal.css`. Inside, **`TerminalView`** draws a `Frame` in plain DOM, the React
`Terminal`'s markup and behaviour without React (settled lines kept by key, scrolling like a terminal, expanding,
the screen-reader list), and **`Playback`** drives a core `Player` on animation frames by `useTranscriptPlayer`'s rules.
The two renderers are kept apart on purpose until a decision to merge them; `test/parity.test.tsx` gives both the same
played frames and compares their DOM. Options are attributes (`window-title`, `theme`, `start-at`, `loop`,
`autoplay="false"`…); it's controlled as a media element (`play()`, `seek()`, `position`; `play`, `pause`, `timeupdate`
events); `src` is read through `sourceForUrl()`, a subclass's extension point. `/class` exports it without defining
the tag; `/react` defines it and declares the tag for React 19's JSX; `/code` writes HTML, React 19, Vue, Angular and
Svelte with the shared printer `@conversationjs/core/code-layout` (its JSX helpers shared with `@conversationjs/react/code`).
`show-controls` adds the same ⋯ button and search bar as React's (`controls.ts`, the same markup, compared by the parity
test).
Design: [`docs/design/web-component.md`](docs/design/web-component.md), React 19:
[`docs/design/react-element.md`](docs/design/react-element.md).

## 4. The server (`@conversationjs/server`)

```mermaid
flowchart TB
    subgraph fs["~/.claude/projects"]
        L1["&lt;project&gt;/&lt;id&gt;.jsonl"]
        L2["&lt;project&gt;/&lt;id&gt;/subagents/agent-*.jsonl + .meta.json"]
    end
    HOME["ClaudeHome<br/>the only module that knows the layout"]
    INFO["log-info<br/>title · cwd · kind · turn open?<br/>(head + tail, core parser)"]
    CAT["Catalog<br/>every session + state, pushed<br/>(dir watch · stat · rescan · ageing)"]
    HUB["Hub<br/>one FileTail per log, shared<br/>TurnIndex · history then live · flow · sub-agents"]
    TR["transports<br/>WS /v1/ws (multiplexed) · SSE /v1/sessions/:id/stream<br/>HTTP /v1/sessions, /v1/sessions/:id/log"]
    ACC["access<br/>Host + Origin checks, consent"]
    EMB["serve() · createConversationServer() · Vite plugin · CLI"]

    L1 & L2 --> HOME
    HOME --> INFO --> CAT
    HOME --> HUB
    CAT --> HUB
    CAT & HUB --> TR
    ACC --> TR
    TR --> EMB
```

### 4.1 ClaudeHome and the session's state

`ClaudeHome` lists session logs (one `stat` each), lists a session's sub-agents with the calls that started them, and
watches the folder. File events are **hints**, `stat` is the truth, and a periodic rescan catches what events miss.

A session's **state comes from its own log**: no process registry, by decision. `readLogInfo` reads a log's head (title,
cwd) and its last 256 KB with the core parser, which says whether a turn is open:

```mermaid
stateDiagram-v2
    direction LR
    working: working<br/>a turn is open
    waiting: waiting<br/>the turn ended (interactive)
    idle: idle
    [*] --> working: a prompt is written
    working --> waiting: turn_duration / end_turn + any record
    working --> idle: open but quiet past the stall limit (30 min)<br/>a crash, a killed process
    waiting --> working: the next prompt
    waiting --> idle: quiet past the recent limit (2 h)
    working --> idle: a headless run (sdk-*) finished
    idle --> working: written again
```

The **Catalog** holds every session's entry (`id`, `project`, `cwd`, `kind`, `title`, `size`, `mtime`, `state`,
`stateSince`), reads only new, changed or newest logs, pushes `added`, `changed` and `removed`, and re-evaluates states
as they age with no write at all. Listing 707 sessions takes about 0.1 s.

### 4.2 The Hub: one tail per log, any number of readers

A `FileTail` follows one file: it delivers whole lines only, keeps a **generation** (inode and birth time, so a
truncated or replaced file is noticed) and is triggered by `fs.watch` with a poll as backup. The Hub keeps one per log,
reference-counted, and stops it a little after the last reader leaves.

```mermaid
sequenceDiagram
    participant C as client
    participant H as Hub
    participant T as FileTail (shared)
    participant F as log on disk
    C->>H: subscribe(id, from, subagents)
    H->>T: acquire, then read() to catch up with the file
    Note over H,T: historyEnd = where the tail stands now
    opt from { turns: -N }
        H->>H: TurnIndex.startOf(-N) (built once, kept current)
    end
    H-->>C: history-start { offset, skipped: { bytes, turns } }
    loop history, paced by the connection (Flow.wait)
        H->>F: readRange(start, historyEnd)
        H-->>C: lines { history: true, offset, generation }
    end
    H-->>C: history-end
    Note over H: lines that arrived meanwhile were held, and are sent now
    loop live
        F-->>T: Claude Code appends
        T-->>H: whole lines
        alt the connection keeps up
            H-->>C: lines { history: false }
        else it is falling behind (Flow.full)
            H-->>C: lagged { offset } (the client resumes from it)
        end
    end
    opt subagents
        H-->>C: each agent's log, history then live, as lines { agent: { id, toolUseId } }
    end
```

- **Resume tokens** (`{ offset, generation }`) on every `lines` message make reconnecting cheap: a sleeping tab or a
  restarted server receives only what it missed. A different generation gets `reset`.
- **The turn index** holds the offset of every prompt, found by `classifyUserRecord`, which turns
  `from: { turns: -1 }` into a seek. This session's 14.8 MB log opens at its last turn as 0.35 MB, about 61 KB
  compressed.
- **Flow control:** history waits until the connection has room. Live lines that would pile up end the subscription
  with `lagged`, and the client catches up from it as paced history.
- **Sub-agents:** a subscription with `subagents` also streams `subagents/agent-*.jsonl`, tagged with the call from
  each `.meta.json`. It picks up new agents as they start, and from a session's last turns leaves out agents quiet
  since before them.

### 4.3 Transports and protocol v1

Everything is under one base path (`/__conversationjs` in the Vite plugin, `/` for `conversationjs serve`):

| Endpoint                                                            | Transport                      | Use                                                                                                          |
| ------------------------------------------------------------------- | ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `GET /v1/sessions?limit=`                                           | HTTP                           | the catalog's newest sessions                                                                                |
| `GET /v1/sessions/:id/log`                                          | HTTP, `Range`                  | a log's bytes                                                                                                |
| `GET /v1/sessions/:id/stream?from=start\|end\|turns:-N&subagents=1` | SSE (gzip)                     | one session; resumes from `Last-Event-ID`; on `lagged` the response ends and `EventSource` resumes by itself |
| `WS /v1/ws`                                                         | WebSocket (permessage-deflate) | the catalog and any number of sessions over one connection                                                   |

The server sends **log lines, not parsed events**: parsing stays in core, in one place, the one tested on 700+ real
logs.

| Client → server                              | Server → client                                  |
| -------------------------------------------- | ------------------------------------------------ |
| `watch-catalog { limit }`, `unwatch-catalog` | `hello { protocol: 1 }`                          |
| `subscribe { session, from, subagents }`     | `catalog`, `session-added / -changed / -removed` |
| `unsubscribe { session }`                    | `history-start`, `lines`, `history-end`          |
|                                              | `lagged`, `reset`, `error { code }`              |

### 4.4 Consent and trust

Session logs hold everything a session saw: code, paths, anything pasted, sometimes secrets. The server enforces this:

```mermaid
flowchart LR
    A["nothing is read<br/>until the server is created"] --> B["the Vite plugin is off<br/>unless CONVERSATIONJS_SESSIONS=1<br/>or enabled: true"]
    B --> C["binds to 127.0.0.1"]
    C --> D["Host must be this machine<br/>(DNS rebinding)"]
    D --> E["Origin must be this machine's page<br/>(HTTP and every WebSocket handshake)"]
    E --> F["safe path segments only;<br/>file paths never sent"]
```

The example app reads your sessions only under `npm run dev:sessions`. Plain `npm run dev` makes no request for them,
and a build never contains the reader. Claude Code's `~/.claude/sessions/` folder (a process registry, with credential
files beside it) is never read. Phase 3 (CVJ-26 to CVJ-30) adds token access, TLS, several stations and redaction.

---

## 5. Live streaming, end to end

```mermaid
sequenceDiagram
    autonumber
    participant CC as Claude Code
    participant FS as session log
    participant SV as server (Catalog + Hub)
    participant CL as TranscriptClient (browser)
    participant PL as Player + StatsTracker
    participant UI as Terminal + panels
    CL->>SV: WebSocket /v1/ws, then watch-catalog
    SV-->>CL: hello, catalog (each session's state)
    CL->>SV: subscribe(id, from: { turns: -3 }, subagents)
    SV-->>CL: history-start (skipped 22 turns), lines…, history-end
    CL->>PL: sink.info(skipped), write(history), historyEnd()
    PL->>UI: frames (the last turn animated, the rest shown)
    CC->>FS: appends a tool call
    FS-->>SV: fs.watch → FileTail reads whole lines
    SV-->>CL: lines (live)
    CL->>PL: write → parser → a tool event (no result yet)
    PL->>UI: the call blinks, the spinner counts
    CC->>FS: appends its result, then turn_duration
    SV-->>CL: lines (live), session-changed (state: waiting)
    PL->>UI: result under the call, "✻ Churned for 54s", the token counter, the stats
    Note over CL,SV: connection lost → reconnect with backoff → re-subscribe from the resume token
```

The pieces are independent: the player and the stats take any `TranscriptSource`, so the same terminal shows a
dropped file, a URL, a scripted session or a live one. `scripts/simulate-session.mjs` writes a made-up session line by
line, sub-agents included, so all of this can be watched without anyone's real sessions:

```sh
npm run build -w @conversationjs/core
node scripts/simulate-session.mjs --dir /tmp/cvj-projects --loop &
CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects npm run dev:sessions
```

---

## 6. Build, test, release

|                                    |                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Workspace                          | npm workspaces: six packages and the example                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Build                              | tsdown → ESM `.js` + `.d.ts`; react's main bundle gets `'use client'` (its `code` entry doesn't) and ships `styles.css`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Checks                             | `npm run typecheck` (TypeScript 6, strict), `npm test` (vitest: core and server in Node, react and the example app in jsdom), `npm run check:packages` (build + publint + are-the-types-wrong, ESM-only profile)                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Tests                              | 550: parser, player, tools, stats and prices, sub-agents, the client (with a stand-in WebSocket), the server against a fake `~/.claude` over real HTTP, SSE and WebSocket, the React hooks and terminal (axe included), the export (text, layout under each `dir`, renderers with pixel-hash snapshots, the GIF checked by an independent decoder, the command, the browser export with an in-process worker), the element (its renderer matched against React's, the generated code checked by each framework's tools); the site (its shell, the ported design system, the blog's plugin, registry and pages whole with axe's page rules, each page's head) |
| Real-log checks (local, not in CI) | Parser and player over every local log; prices against Claude Code's own cost; old against new parser, event for event                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| CI                                 | GitHub Actions: Node 24 (the packages' `engines` floor) and 26 run everything above, build the example against the built packages, and run the built packages                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Publishing                         | All six at one version, cut by `.github/workflows/cut-release.yml` (a release branch, the bump, a draft PR into `main`), published by `.github/workflows/release.yml` when the bump reaches `main`: npm trusted publishing (no token, provenance) in dependency order, then the `v<version>` tag, the GitHub release and the PR back into `development`; steps in `docs/DESIGN.md`                                                                                                                                                                                                                                                                           |
| Site                               | [conversationjs.dev](https://conversationjs.dev), the example app built against the built packages, a page rendered ahead of time per address (`npm run build:static`), checked and deployed to GitHub Pages by `.github/workflows/pages.yml` on every push to `main`; the custom domain is the repository's Pages setting                                                                                                                                                                                                                                                                                                                                   |

## 7. How work is organised

- **Board:** `KANBAN.jsonl`, one JSON card per line. Its first line defines columns, types (including `epic`), priorities
  and fields.
- **Branches:** `main` is the release line; `development` collects approved work.
    - A standalone feature: `feature/<slug>` → a PR into `development` once approved.
    - Part of an epic (live streaming): `feature/CVJ-<n>-<slug>` from `feature/live-streaming` → merged into it once
      approved.
- **Commits:** one per logical change.

## 8. Glossary

| Term                  | Meaning                                                                            |
| --------------------- | ---------------------------------------------------------------------------------- |
| Record                | One line of a session log, parsed                                                  |
| Event                 | What happened, normalised from records                                             |
| Phase                 | A slice of playback time for an event (type, stream, run, …)                       |
| Frame                 | What the terminal shows at a moment                                                |
| Turn                  | From a prompt to the agent handing back                                            |
| Context               | A request's whole prompt: input + cache read + cache write                         |
| Claude Code's counter | Context + the reply's output                                                       |
| Generation            | A log file's identity (inode + birth time); resume tokens are only valid within it |
| Resume token          | `{ offset, generation }`: where a client stopped                                   |
| Sub-agent             | An `Agent` call's own conversation, in its own log                                 |
| Headless              | A `claude -p` / SDK session (`entrypoint: sdk-*`)                                  |
