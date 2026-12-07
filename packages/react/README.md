# @conversationjs/react

React bindings for [`@conversationjs/core`](https://www.npmjs.com/package/@conversationjs/core). They replay **Claude
Code session logs** as a live terminal, from a finished session or from one still being written.

```sh
npm install @conversationjs/react
```

```tsx
import { useMemo } from 'react';
import { TranscriptPlayer, fromUrl } from '@conversationjs/react';
import '@conversationjs/react/styles.css';

export const Hero = () => {
    const source = useMemo(() => fromUrl('/session.jsonl'), []);
    return <TranscriptPlayer source={source} title="~/app — claude" rows={16} loop theme="light" />;
};
```

React 18 or later. On React 19, the Web Component
[`@conversationjs/element`](https://www.npmjs.com/package/@conversationjs/element) works too
(`import '@conversationjs/element/react'`, then `<conversation-player>`):

|                                                     | React 18      | React 19 and later |
| --------------------------------------------------- | ------------- | ------------------ |
| `@conversationjs/react` (`<TranscriptPlayer>`)      | yes           | yes                |
| `@conversationjs/element` (`<conversation-player>`) | through a ref | yes, as is         |

Everything from `@conversationjs/core` is re-exported (`fromUrl`, `fromEventSource`, `fromFileHandle`,
`scriptToJsonl`…), so one import is enough.

`useGifExport()` records a session as an animated GIF with
[`@conversationjs/export`](https://www.npmjs.com/package/@conversationjs/export), an optional peer: install it only if
you use the hook. The hook loads it on demand. With it installed, Vite needs `worker: { format: 'es' }` (see that
package's README).

## `useTranscriptPlayer(source, options)`

The hook drives a `Player` with `requestAnimationFrame` and re-renders only when what is on screen changes.

```tsx
const { frame, status, playing, toggle, seek, position, duration, meta, skipToEnd, setSpeed } = useTranscriptPlayer(source, {
    history: 1, // replay the last turn of what is already there, then follow
    speed: 2,
    loop: false,
    showThinking: false,
    autoPlay: true,
    reducedMotion: 'respect', // under prefers-reduced-motion: start paused, showing everything settled
    startAt: 28_000, // start 0:28 into the replay (ms of playback, `position`'s unit); restart and loop go back to 0
});
return <Terminal frame={frame} title={meta.title} scrollback />;
```

`source` is a `TranscriptSource` or a log's text. **Keep it in `useMemo`**: a new source, by identity, starts a new
player, and so do changes to `history`, `showThinking`, `loop`, `maxLag`, `timing`, `limits`, `tools` or `startAt`.
`speed` applies in place.

`status` is one of: `idle`, `loading`, `playing`, `paused`, `waiting` (caught up with a live log), `ended`, `error`.

## `<Terminal frame={frame} />`

The presentational part, which you can feed any frame (including `frameAt(jsonl, ms)` for a still).

| Prop                         | Default                 |                                                                                 |
| ---------------------------- | ----------------------- | ------------------------------------------------------------------------------- |
| `title`                      | —                       | the window's title                                                              |
| `rows`                       | `18`                    | visible transcript rows                                                         |
| `scrollback`                 | `true`                  | scroll like a terminal (see below); `false` for a fixed window of the last rows |
| `theme`                      | `'dark'`                | `'dark'` or `'light'`; fine-tune with `--cvj-*` custom properties               |
| `actions`                    | —                       | buttons for the title bar                                                       |
| `chrome`                     | `true`                  | draw the title bar                                                              |
| `label`                      | `'Claude Code session'` | the accessible name                                                             |
| `transcriptForScreenReaders` | `true`                  | the settled transcript as a visually hidden list                                |
| `showTokens`                 | `true`                  | the conversation's token count at the bottom right, as Claude Code shows it     |
| `expandable`                 | `true`                  | tool calls are short; a click shows one's full command and output, Ctrl+O all   |

### Expanding a tool call

Tool calls are shown short: the first line of the command, a few result lines, then "… +N lines (ctrl+o to expand)".
A click on a call (its header, or its "… +N lines") shows its full command and every output line, as Claude Code shows
them; another click shortens it again. Ctrl+O in the focused terminal expands or collapses all of them. The full lines
are built only when asked for (`line.expand()` in `@conversationjs/core`), so a long output costs nothing until it is
opened.

### Scrolling

The transcript scrolls like a terminal's:

- **Untouched**, it follows new output.
- **Scrolled up** (wheel, touch, scrollbar, or Page Up and the arrow keys once it is focused), it stays where the
  reader put it while output keeps arriving below.
- **Back at the bottom**, it follows again. A restart or a seek back follows from the bottom too.

It lets go on the first wheel tick, before the browser's scroll event. Output arrives several times a second, and
waiting for that event would snap the reader back down. For a page where the terminal is only a picture (a landing-page
hero), `scrollback={false}` gives a fixed, bottom-aligned window instead.

The same behaviour is available for any growing container: `useFollowOutput(ref, contentKey, { resetKey })`.

## `<TranscriptPlayer source={…} />`

The hook plus the terminal, with a play/pause button in the title bar (and `showRestart` for a restart button). It takes
every hook option and every `Terminal` prop, and `labels` for translation. A `ref` gets the controls, for controls of
your own (`seek`, `position`, `duration`…).

```tsx
<TranscriptPlayer source={source} startAt={28_000} /> // starts 0:28 into the replay
```

### Search: `showControls`

`showControls` adds a ⋯ button beside play/pause. It opens a bar under the title bar that searches the whole session,
including what hasn't played yet: Messages (the prompts and the assistant's text) or Everything the player can show
(tool calls and their output, thinking when `showThinking` is on), with Match case, Whole word and Regular expression.
Typing counts and highlights; Enter (Shift+Enter: back) or the arrows go to a match and pause there, seeking to it
when it hasn't played yet and opening its tool call when it's collapsed. Escape closes the bar; Ctrl+F (Cmd+F) opens it
while the focus is in the player, and the browser's own find works everywhere else.

```tsx
<TranscriptPlayer source={source} showControls />
```

With the hook and your own `Terminal`, `useTranscriptSearch(controls, { rows, scrollback })` gives the same: pass its
`terminal` to the `Terminal`'s `search` prop, and draw `<ControlsBar>` (or a bar of your own) as its `toolbar`.

## Live sessions

With [`@conversationjs/server`](https://www.npmjs.com/package/@conversationjs/server) serving your Claude Code sessions:

```tsx
const client = useTranscriptClient('/__conversationjs/v1/ws'); // one WebSocket for everything below
const { sessions, state } = useLiveSessions(client); // newest first, each 'working' | 'waiting' | 'idle', live
const source = useLiveSession(client, selectedId, { from: { turns: -3 }, subagents: true }); // its last 3 turns, then live
const { frame, stats } = useTranscriptPlayer(source, { history: 1, stats: true }); // replay the last turn, then follow
```

The client reconnects by itself, and each open session resumes from the last lines it received.

## Get the code: `@conversationjs/react/code`

For a "get the code" page: the React code that shows a session, with the options a reader picked. It's plain functions
with no React, so it runs anywhere, a server component included.

```ts
import { reactCode } from '@conversationjs/react/code';

const { code, fileName, install, logFile } = reactCode({
    form: 'player', // 'player': <TranscriptPlayer>; 'hook': useTranscriptPlayer + <Terminal>; 'live': a live session
    load: 'url', // 'url': fromUrl(), the log in the site's public/ folder; 'import': bundled, import log from '…?raw' (Vite)
    log: '/conversations/0f3c5a2e-7b41-4c9d-9e2a-1d6f8b3c4e51.jsonl',
    props: { theme: 'light', speed: 2, loop: true },
});
// code: SessionReplay.tsx; install: 'npm install @conversationjs/react';
// logFile: { path: 'conversations/0f3c….jsonl', relativeTo: 'public' }
```

The code writes only the props that differ from the defaults (`TERMINAL_DEFAULTS`, `PLAYER_DEFAULTS`…, exported too),
and is laid out as Prettier lays it out with its defaults, so pasting it into a project leaves nothing to reformat.

## Stats

```tsx
// In step with a replay: the figures as of the moment on screen, and for the whole log
const { frame, stats } = useTranscriptPlayer(source, { stats: true });
stats?.now.context; // the context as it was at this point of the replay
stats?.now.percent; // … of the model's window
stats?.total.cost.usd; // everything read so far

// Without a replay: a finished log's figures, or a live one's, kept current
const { stats, status } = useConversationStats(source, { windowK: 0.65 });
```

`useConversationStats` batches updates to one per animation frame, so reading a long log doesn't re-render once per
record. See `@conversationjs/core`'s README for what each figure means.

## Accessibility

- The animated screen is `aria-hidden`. Screen readers get the settled transcript as a list.
- Moving content can always be paused (WCAG 2.2.2).
- Under `prefers-reduced-motion`, the player starts paused on the settled session, and the verb's shimmer stops.

## Theming

```css
.my-hero .cvj-terminal {
    --cvj-bg: #0d0d12;
    --cvj-accent: #e0805f; /* the spinner and verb */
    --cvj-font: 'JetBrains Mono', monospace;
    --cvj-font-size: 12px;
    --cvj-radius: 16px;
}
```
