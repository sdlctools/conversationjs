# Put a session on a web page

The session plays in your page as a terminal, the way Claude Code drew it: the prompt typed, the spinner, the words
streaming in, each tool call blinking until its result lands.

Mask the log before it goes on a page ([Mask the secrets in a log](mask-a-log.md)), and put the masked copy in your
site's public files, for example `public/conversations/session.jsonl`.

## On your machine

**Plain HTML, or any framework:** the `<conversation-player>` Web Component
([`@conversationjs/element`](../../packages/element)), from a CDN, nothing to install:

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/@conversationjs/element@0.1/+esm"></script>

<conversation-player src="/conversations/session.jsonl" window-title="~/app — claude" theme="light" loop></conversation-player>
```

With a bundler, `npm install @conversationjs/element` and `import '@conversationjs/element';` once. Vue needs
`isCustomElement: (tag) => tag === 'conversation-player'` in its compiler options; Angular needs
`CUSTOM_ELEMENTS_SCHEMA`. Attributes: `src`, `theme` (`dark` or `light`), `rows` (18), `speed` (1), `loop`,
`autoplay="false"`, `window-title`.

**React** has two ways in. Which React versions each supports:

|                                                     | React 18      | React 19 and later |
| --------------------------------------------------- | ------------- | ------------------ |
| `@conversationjs/react` (`<TranscriptPlayer>`)      | yes           | yes                |
| `@conversationjs/element` (`<conversation-player>`) | through a ref | yes, as is         |

The React component: `npm install @conversationjs/react` ([`@conversationjs/react`](../../packages/react)), then:

```tsx
import { useMemo } from 'react';
import { TranscriptPlayer, fromUrl } from '@conversationjs/react';
import '@conversationjs/react/styles.css';

export const SessionReplay = () => {
    const source = useMemo(() => fromUrl('/conversations/session.jsonl'), []);
    return <TranscriptPlayer source={source} title="~/app — claude" rows={16} loop theme="light" />;
};
```

For your own controls, `useTranscriptPlayer` and `<Terminal>` are the hook and the view apart (the package's README).

The Web Component, on React 19 and later: `npm install @conversationjs/element`, then:

```tsx
import '@conversationjs/element/react';

export default function SessionReplay() {
    return <conversation-player src="/conversations/session.jsonl" window-title="~/app — claude" rows={16} loop theme="light" />;
}
```

`@conversationjs/element/react` defines the element and declares its tag for React's JSX. An attribute that is on by
default takes the string `"false"` (`chrome="false"`); the element's events are `onended`, `ontimeupdate`, `onplay`,
`onpause`.

## Online, on conversationjs.dev

[Get the code](https://conversationjs.dev/code) writes the code for you:

1. Open your log, or drop it on the page (or keep the bundled sample). It stays in your browser: nothing is uploaded.
2. Pick the framework: HTML, React, Vue, Angular or Svelte. On React, pick the React component (React 18+) or the
   Web Component (React 19+); the tab shows which React versions each supports.
3. Choose what to show (the history, speed, loop) and how it looks (theme, rows, direction).
4. The preview plays your session with those options; the sidebar plays, pauses and seeks it, and **Start here**
   writes the position into the code. Copy the code into your page, or edit it first. To run your edited code as you
   type, open **Live preview**: [play.conversationjs.dev](https://play.conversationjs.dev) opens with the same options
   (paste your edits there).
