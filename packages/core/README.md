# @conversationjs/core

Replay **Claude Code session logs** (`~/.claude/projects/<project>/<session>.jsonl`) as a terminal, on a clock. It works
on a finished log or on one still being written. This package is framework-agnostic with zero dependencies: parse,
play, and draw the frames however you like. For React, use
[`@conversationjs/react`](https://www.npmjs.com/package/@conversationjs/react).

```sh
npm install @conversationjs/core
```

## Play a log

```ts
import { Player, fromUrl } from '@conversationjs/core';

const player = new Player({ loop: true });
const stop = player.connect(fromUrl('/session.jsonl'));

let last = performance.now();
requestAnimationFrame(function tick(now) {
    player.advance(now - last); // wall-clock ms; playback speed is applied inside
    last = now;
    draw(player.frame()); // your renderer
    requestAnimationFrame(tick);
});
```

A `Frame` is everything the terminal shows at that moment:

| Field                         |                                                                                                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `committed`, `committedCount` | settled transcript lines. The array is append-only and its line objects never change, so you can memoise per line                                  |
| `transient`                   | lines being drawn right now: text streaming in, a tool call running                                                                                |
| `status`                      | `idle`, `working` (`glyph`, `verb`, `seconds`, `tokens`), or `done` (`verb`, `seconds`)                                                            |
| `input`, `cursor`             | the prompt box: what is typed so far, and whether the cursor is drawn                                                                              |
| `blinkOn`                     | the blink phase for running tools' bullets                                                                                                         |
| `tokens`                      | the conversation's size as of what is on screen: Claude Code's bottom-right counter (the last request's input + cache read + cache write + output) |
| `key`                         | changes whenever anything visible changes, so you can skip identical frames                                                                        |

Each `Line` has a `kind` (`prompt`, `text`, `thinking`, `tool`, `result`, `diff-add`, `diff-del`, `diff-ctx`, `more`,
`notice`, `error`, `blank`) and styled `spans` (`bold`, `italic`, `code`, `dim`, `link`). `tool` lines also carry
`{ name, state: 'running' | 'done' | 'error' }`. A tool call's lines share a `block` id, and when they were shortened, its first line's `expand()` builds the full lines (the whole command, every result line) on demand.

For stills, tests and server rendering, `frameAt(jsonl, ms)` and `finalFrame(jsonl)` are pure.

## Sources

| Source                                  |                                                                                                                                                                                                     |
| --------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `fromText(jsonl)`                       | a whole log as a string                                                                                                                                                                             |
| `fromUrl(url, { follow?, interval? })`  | streamed while it downloads. With `follow`, it keeps polling with `Range` requests                                                                                                                  |
| `fromFile(file)`                        | a picked or dropped `File`, read once                                                                                                                                                               |
| `fromFileHandle(handle, { interval? })` | **a local file followed as it grows** (File System Access API: Chrome, Edge)                                                                                                                        |
| `fromEventSource(url)`                  | one session streamed by `@conversationjs/server` (SSE, protocol v1); resumes after a reconnect                                                                                                      |
| `new TranscriptClient(wsUrl).open(id)`  | **sessions from `@conversationjs/server` over one WebSocket**: the live session list (`client.sessions`, each working / waiting / idle) and any number of sessions, each resuming after a reconnect |
| `fromRecords(records)`                  | parsed records, e.g. a scripted session                                                                                                                                                             |

A source is `{ live, start(sink) => stop }`, so writing your own (WebSocket, API) is a few lines.

## Following a live log

The player treats a growing log naturally:

- A tool call whose result has not been logged yet **blinks until it arrives**.
- When playback catches up with the log, it waits with the spinner going. The counter runs in real time from the
  newest record.
- When the log runs ahead (a burst of records, or a long history), playback **speeds up** to stay within `maxLag` ms
  (default 15 s).
- `history`: what was already in the log when it was opened is replayed (`'animate'`), shown at once (`'instant'`), or
  only its last _n_ turns are replayed (a number).

## Options

```ts
new Player({
    speed: 1,
    loop: false, // play a finished log again
    history: 'animate', // 'instant' | number of last turns to animate
    maxLag: 15_000,
    showThinking: false,
    timing: { typeChar: 38, streamChar: 12, toolRun: 1300 /* … see DEFAULT_TIMING */ },
    limits: { resultLines: 4, diffLines: 16, argChars: 100, promptLines: 10 },
    tools: {
        // Replace how a tool looks, or hide it
        Deploy: { title: () => 'Ship', arg: (input) => String(input.env), result: (result, input, ctx) => resultLines(['🚀'], ctx) },
        ToolSearch: { hidden: true },
    },
});
```

Built-in presenters follow Claude Code's look: `Bash`, `Read`, `Edit`/`MultiEdit` (as **Update** with a numbered
diff), `Write`, `Grep`/`Glob` (as **Search**), `WebFetch`, `WebSearch`, `Task`/`Agent`, `TodoWrite`, `AskUserQuestion`,
`Skill`, and MCP tools (`server - tool (MCP)`).

## Scripted sessions

Here is a landing page with no real log to show:

```ts
import { scriptToJsonl, fromText } from '@conversationjs/core';

const jsonl = scriptToJsonl({
    cwd: '/work/app',
    turns: [
        {
            prompt: 'Add retries to the import job',
            steps: [
                { say: "I'll read the job first." },
                { tool: 'Read', input: { file_path: '/work/app/src/job.ts' }, lines: 48 },
                { tool: 'Edit', input: { file_path: '/work/app/src/job.ts', old_string: 'retries: 0', new_string: 'retries: 4' }, line: 12 },
                { say: 'Done.' },
            ],
        },
    ],
});
```

It produces the same records Claude Code writes, so it plays exactly like a real log.

## Search

`TranscriptSearch` finds text in everything a player will show, not only what has played: each match has the
playback position where its line appears (`seek(match.at)`). It reads `player.settledLines()`, every line the replay
settles with its index in `frame.committed`, and grows with a live log.

```ts
import { TranscriptSearch, markKey, markLine } from '@conversationjs/core';

const search = new TranscriptSearch(player); // { expandable: false } to search collapsed tool output as shown
search.set({ query: 'npm test', scope: 'everything', matchCase: false, wholeWord: false, regex: false });
const match = search.step(1); // the first match; step(-1) goes back, wrapping
player.seek(match.at);
markLine(line, search.marks(markKey(match.line, match.sub))); // a line's spans, its matches marked, to draw
```

Plain search skips Arabic vowel marks (`كتب` finds `كَتَبَ`), and Whole word knows every script's letters.

## Conversation stats

A conversation's tokens, API-equivalent cost, context size against the model's window, cache behaviour, tools, timing,
compactions and the plan's rate-limit windows. You can compute them once over a whole log, or keep them current while
the log grows.

```ts
import { computeStats, StatsTracker, fromEventSource } from '@conversationjs/core';

// Final: a whole log at once
const stats = computeStats(jsonl);
stats.cost.usd; // API-equivalent dollars
stats.context.current; // the last request's prompt: the conversation's size now
stats.context.percent; // … of the model's window
stats.turns; // per-turn requests, tokens, cost, context, duration
stats.requests; // every request: a timeline for charts

// Live: as the log is written
const tracker = new StatsTracker({ windowK: 0.65 });
tracker.subscribe(() => render(tracker.snapshot()));
tracker.connect(fromEventSource(url));
tracker.at(Date.parse('2026-11-28T10:15:00Z')); // the context, tokens and cost as of that moment
```

With a player, `new Player({ stats: true })` keeps `player.stats`, and `player.stats.at(player.playbackTs)` gives the
figures as of the moment on screen.

How it counts (after jira-sdlc-web's `core/run_costs.py`):

- **A request** is one assistant message, counted once per `message.id`. Claude Code writes one line per content block.
- **Context** is a request's whole prompt: uncached input + cache read + cache writes.
- **Sub-agents** are counted apart and kept out of the context. In a session log a sub-agent's work is in its own file
  (`<session>/subagents/`): feed it too, or compare with `reported` (Claude Code's own totals, which include it).
- **Cost** uses the Claude API list prices (`DEFAULT_PRICES`, read 2026-11-29), including Haiku 5.5's prompt-length
  tiers, fast mode, US-only inference and web search. Pass `prices` to override. A model without prices has no cost,
  never $0 (`cost.complete`, `cost.unpricedModels`). On a Pro/Max plan, read it as a share of your usage, not a bill;
  set `windowK` (dollars per 1% of your 5-hour window) to get `cost.fiveHourWindowPercent`.
- **`claude -p` stream-json:** each assistant event carries the usage from its message's _start_, so its output count is
  a small fraction of the real one (about 1.6% across 167 runs measured). Context and cache figures are complete. Once
  the final `result` arrives, `cost.usd` comes from its totals (`cost.basis: 'reported'`), and `tokens.outputComplete`
  is false.
- **A cache miss** is a request that read less than half of the previous request's context from the cache (the cache
  expired, or the prompt's prefix changed). `cache.warmUntil` is an hour after the last request when the session wrote
  with the 1-hour TTL, as Claude Code does.

Checked against Claude Code's own figures on 873 real logs: pricing its token totals with this table reproduces its cost
exactly for every run stream, and within 0.2% for session logs (where Haiku 5.5's per-request tiers can't be
reconstructed from the totals).

## Serving logs live

The Node side (finding sessions, following a log as it grows, streaming it to a browser) is in
[`@conversationjs/server`](https://www.npmjs.com/package/@conversationjs/server). This package stays free of Node APIs.

## Credits

The layout model (a scrolling transcript over a pinned status line and prompt), the spinner glyphs and the tool states
follow [agent-log-gif](https://github.com/ysamlan/agent-log-gif) by ysamlan (Apache-2.0), which takes them from
Claude Code itself. No code was copied; this is an independent TypeScript implementation.
