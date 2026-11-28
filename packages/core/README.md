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
    draw(player.frame());       // your renderer
    requestAnimationFrame(tick);
});
```

A `Frame` is everything the terminal shows at that moment:

| Field | |
| --- | --- |
| `committed`, `committedCount` | settled transcript lines. The array is append-only and its line objects never change, so you can memoise per line |
| `transient` | lines being drawn right now: text streaming in, a tool call running |
| `status` | `idle`, `working` (`glyph`, `verb`, `seconds`, `tokens`), or `done` (`verb`, `seconds`) |
| `input`, `cursor` | the prompt box: what is typed so far, and whether the cursor is drawn |
| `blinkOn` | the blink phase for running tools' bullets |
| `key` | changes whenever anything visible changes, so you can skip identical frames |

Each `Line` has a `kind` (`prompt`, `text`, `thinking`, `tool`, `result`, `diff-add`, `diff-del`, `diff-ctx`, `more`,
`notice`, `error`, `blank`) and styled `spans` (`bold`, `italic`, `code`, `dim`, `link`). `tool` lines also carry
`{ name, state: 'running' | 'done' | 'error' }`.

For stills, tests and server rendering, `frameAt(jsonl, ms)` and `finalFrame(jsonl)` are pure.

## Sources

| Source | |
| --- | --- |
| `fromText(jsonl)` | a whole log as a string |
| `fromUrl(url, { follow?, interval? })` | streamed while it downloads. With `follow`, it keeps polling with `Range` requests |
| `fromFile(file)` | a picked or dropped `File`, read once |
| `fromFileHandle(handle, { interval? })` | **a local file followed as it grows** (File System Access API: Chrome, Edge) |
| `fromEventSource(url)` | **a log streamed by the tail server** (below); resumes from the last byte after a reconnect |
| `fromRecords(records)` | parsed records, e.g. a scripted session |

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
    loop: false,             // play a finished log again
    history: 'animate',      // 'instant' | number of last turns to animate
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
    turns: [{
        prompt: 'Add retries to the import job',
        steps: [
            { say: "I'll read the job first." },
            { tool: 'Read', input: { file_path: '/work/app/src/job.ts' }, lines: 48 },
            { tool: 'Edit', input: { file_path: '/work/app/src/job.ts', old_string: 'retries: 0', new_string: 'retries: 4' }, line: 12 },
            { say: 'Done.' },
        ],
    }],
});
```

It produces the same records Claude Code writes, so it plays exactly like a real log.

## Node: the tail server

```ts
import { transcriptsVitePlugin, transcriptMiddleware, serveTranscripts, findSessions, tailFile } from '@conversationjs/core/node';
```

- `transcriptsVitePlugin({ base: '/__transcripts' })` mounts the endpoints on Vite's dev server. **It is off unless
  opted in.** By default it reads nothing unless the dev server was started with `CONVERSATIONJS_SESSIONS=1`, so
  having it in a shared config exposes nobody's sessions. Pass `enabled: true | false` to decide in code (from your own
  flag or Vite's `--mode`). It never runs in a build (`apply: 'serve'`).
- `transcriptMiddleware()` is connect-style (Express and similar). It serves:
  - `GET /sessions`: the newest logs (`id`, `project`, `title`, `cwd`, `size`, `mtime`)
  - `GET /sessions/:project/:id`: a log's text
  - `GET /sessions/:project/:id/stream`: the log as Server-Sent Events (`history`, `history-end`, then `append`)
- `npx conversationjs serve [--port 4777]` and `npx conversationjs list [--project <dir>]` do the same from the command
  line.

**Session logs contain everything a session saw**: code, paths, and anything pasted into a prompt. The server answers
only requests addressed to localhost (a DNS-rebinding guard), grants CORS only to localhost origins unless you pass
`allowOrigin`, rejects path traversal, and binds to `127.0.0.1`. Don't expose it beyond your machine.

## Credits

The layout model (a scrolling transcript over a pinned status line and prompt), the spinner glyphs and the tool states
follow [agent-log-gif](https://github.com/ysamlan/agent-log-gif) by ysamlan (Apache-2.0), which takes them from
Claude Code itself. No code was copied; this is an independent TypeScript implementation.
