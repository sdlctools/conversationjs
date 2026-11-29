# @conversationjs/server

Serves Claude Code session logs to the browser, **live**: the list of sessions with what each is doing (working,
waiting for its user, idle), kept current, and any session streamed as Claude Code writes it. This is the Node side of
[conversationjs](https://github.com/sdlctools/conversationjs). In the browser, `TranscriptClient` from
`@conversationjs/core` and the hooks in `@conversationjs/react` read it. The design is in `docs/design/live-streaming.md`.

```sh
npx conversationjs list               # the newest sessions and their state
npx conversationjs serve              # serve them on http://127.0.0.1:4777 (this machine only)
npx conversationjs serve --project ~/work/app --port 4800
```

## Reading your sessions is an act of consent

Logs hold everything a session saw: code, paths, anything pasted, sometimes secrets. So the server reads nothing until
it is created: by running `conversationjs serve`, by calling `serve()` or `createConversationServer()`, or with the
Vite plugin, which stays off unless the dev server is started with `CONVERSATIONJS_SESSIONS=1` (or `enabled: true`).
It answers only requests addressed to this machine, from this machine's pages (Host and Origin are checked on every
request and WebSocket handshake), and never sends file paths. `--project` narrows what it serves.

## Embedding

```ts
// Vite: serves under /__conversationjs on the dev server (off unless opted in)
import { conversationsVitePlugin } from '@conversationjs/server';
export default defineConfig({ plugins: [react(), conversationsVitePlugin()] });

// Any Node HTTP server (Express, Fastify's raw server, plain http)
import { createConversationServer } from '@conversationjs/server';
const conversations = createConversationServer({ base: '/api/conversations' });
app.use(conversations.handleRequest);
server.on('upgrade', (req, socket, head) => {
    if (!conversations.handleUpgrade(req, socket, head)) socket.destroy();
});
```

In the browser:

```tsx
const client = useTranscriptClient('/__conversationjs/v1/ws');
const { sessions } = useLiveSessions(client); // [{ id, title, cwd, kind, state: 'working' | 'waiting' | 'idle', … }]
const source = useLiveSession(client, sessions[0]?.id); // a TranscriptSource
const { frame, stats } = useTranscriptPlayer(source, { history: 1, stats: true });
```

## Endpoints (protocol v1)

|                                                     |                                                                                                        |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `GET <base>/v1/sessions?limit=100`                  | the newest sessions (`{ protocol, sessions }`)                                                         |
| `GET <base>/v1/sessions/:id/log`                    | a log's bytes (`Range` supported)                                                                      |
| `GET <base>/v1/sessions/:id/stream?from=start\|end` | one session as Server-Sent Events; a reconnect resumes from `Last-Event-ID`                            |
| `WS <base>/v1/ws`                                   | one connection for the list (`watch-catalog`) and any number of sessions (`subscribe` / `unsubscribe`) |

The server sends **log lines**, not parsed events; parsing happens in the browser, in `@conversationjs/core`.

- **Start where you need:** `from: 'start' | 'end' | { turns: -N }`. A turn index (the offset of every prompt) turns
  "the last turn" into a seek: a 14.8 MB running session opens as 0.35 MB. Each history begins with `history-start`,
  which says what it skipped (`bytes`, `turns`), so totals can be labelled partial.
- **Resume:** each `lines` message carries a resume token (`offset` + the file's `generation`). Re-subscribing with it
  sends only what was missed, so a sleeping tab or a restarted server costs nothing more. A truncated or replaced file
  sends `reset`.
- **Slow readers:** history is sent no faster than the connection takes it. A connection that falls behind on live
  lines gets `lagged` (with its token) and catches up from there. Over SSE the response ends and `EventSource`
  resumes by itself.
- **Compression:** permessage-deflate on the WebSocket, and gzip on SSE (flushed per event).
- **Sub-agents:** with `subagents: true`, a session's sub-agents' logs (`<session>/subagents/`) stream too, each line
  tagged with its agent and the `Agent` call that started it. New sub-agents are picked up as they start.

## How it works

- **ClaudeHome** is the only module that knows Claude Code's file layout (`~/.claude/projects/<project>/<id>.jsonl`).
- **Catalog**: every log, its title, working directory, kind (interactive or headless) and **state, from the log
  itself**:
    - **working:** a turn is open, written within `stallMs` (default 30 min);
    - **waiting:** the last turn ended, written within `recentMs` (default 2 h; interactive sessions only);
    - **idle:** anything else, including a headless run that finished.

    File events trigger re-checks, `stat` is the truth, and a periodic rescan catches missed events. States age with
    time alone.

- **Hub**: one tail per log however many clients watch it. It delivers whole lines only, history up to the moment of
  subscribing and then live lines, with nothing lost or repeated, and stops a tail a little after its last reader
  leaves.

## Trying it without your own sessions

```sh
npm run build -w @conversationjs/core
node scripts/simulate-session.mjs --dir /tmp/cvj-projects --loop      # writes a made-up session, line by line
CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects npm run dev:sessions    # the example app, reading that folder
```
