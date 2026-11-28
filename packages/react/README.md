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

Everything from `@conversationjs/core` is re-exported (`fromUrl`, `fromEventSource`, `fromFileHandle`,
`scriptToJsonl`…), so one import is enough.

## `useTranscriptPlayer(source, options)`

The hook drives a `Player` with `requestAnimationFrame` and re-renders only when what is on screen changes.

```tsx
const { frame, status, playing, toggle, seek, position, duration, meta, skipToEnd, setSpeed } = useTranscriptPlayer(source, {
    history: 1,      // replay the last turn of what is already there, then follow
    speed: 2,
    loop: false,
    showThinking: false,
    autoPlay: true,
    reducedMotion: 'respect', // under prefers-reduced-motion: start paused, showing everything settled
});
return <Terminal frame={frame} title={meta.title} scrollback />;
```

`source` is a `TranscriptSource` or a log's text. **Keep it in `useMemo`**: a new source, by identity, starts a new
player, and so do changes to `history`, `showThinking`, `loop`, `maxLag`, `timing`, `limits` or `tools`. `speed`
applies in place.

`status` is one of: `idle`, `loading`, `playing`, `paused`, `waiting` (caught up with a live log), `ended`, `error`.

## `<Terminal frame={frame} />`

The presentational part, which you can feed any frame (including `frameAt(jsonl, ms)` for a still).

| Prop | Default | |
| --- | --- | --- |
| `title` | — | the window's title |
| `rows` | `18` | visible transcript rows |
| `scrollback` | `false` | let the reader scroll back. It follows new lines while scrolled to the bottom |
| `theme` | `'dark'` | `'dark'` or `'light'`; fine-tune with `--cvj-*` custom properties |
| `actions` | — | buttons for the title bar |
| `chrome` | `true` | draw the title bar |
| `label` | `'Claude Code session'` | the accessible name |
| `transcriptForScreenReaders` | `true` | the settled transcript as a visually hidden list |

## `<TranscriptPlayer source={…} />`

The hook plus the terminal, with a play/pause button in the title bar (and `showRestart` for a restart button). It takes
every hook option and every `Terminal` prop, and `labels` for translation. A `ref` gets the controls.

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
