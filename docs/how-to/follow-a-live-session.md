# Show a session live while Claude Code is still writing it

A page shows a session as it happens: each prompt, each tool call and its result, as Claude Code writes them to the
log. Logs are read only after you opt in, and only on your machine.

## On your machine

[`@conversationjs/server`](../../packages/server) serves your sessions to the browser, to this machine only, and
[`@conversationjs/react`](../../packages/react) plays them.

**Without a dev server:** serve one project's sessions on http://127.0.0.1:4777:

```sh
npx --yes -p @conversationjs/server@0.1 conversationjs serve --project ~/work/app
```

**In a Vite app:** the plugin serves them under `/__conversationjs` on the dev server, off unless the dev server is
started with `CONVERSATIONJS_SESSIONS=1`:

```ts
// vite.config.ts
import { conversationsVitePlugin } from '@conversationjs/server';
export default defineConfig({ plugins: [react(), conversationsVitePlugin()] });
```

Then, in the page:

```tsx
const client = useTranscriptClient('/__conversationjs/v1/ws'); // or 'ws://127.0.0.1:4777/v1/ws'
const { sessions } = useLiveSessions(client); // live, each working / waiting / idle
const source = useLiveSession(client, sessions[0]?.id); // its history, then live
const { frame } = useTranscriptPlayer(source, { history: 1 }); // replay the last turn, then follow
return <Terminal frame={frame} />;
```

Any Node server can host it too (`createConversationServer`, the package's README).

## Online, on conversationjs.dev

The [player](https://conversationjs.dev) follows one log file as it grows, in Chrome or Edge:

1. Click **Follow a file as it grows…** and pick the session's `.jsonl` (where it is: [Find a session's log](find-a-log.md)).
2. It replays the last turn, then plays each new line as Claude Code writes it.

The file is read in your browser and never uploaded. Firefox and Safari can't follow a file (they lack the File System
Access API); they can open it once.
