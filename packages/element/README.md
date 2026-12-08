# @conversationjs/element

`<conversation-player>`: a Claude Code session log replayed as a live terminal, as a Web Component. It works in plain
HTML and in any framework (Angular, Vue, Svelte, React 19, server-rendered pages) with one implementation. Part of
[conversationjs](https://github.com/sdlctools/conversationjs).

```html
<script type="module" src="https://cdn.jsdelivr.net/npm/@conversationjs/element@0.1/+esm"></script>

<conversation-player src="/conversations/0f3c5a2e-….jsonl" theme="light" loop></conversation-player>
```

The log is a session's `.jsonl` file from `~/.claude/projects/…`, served by your site. **Mask its secrets before you
publish it:** `npx conversationjs-redact session.jsonl -o public/conversations/session.jsonl`.

## Install

From a CDN, no build step: the `<script>` above (jsDelivr's `/+esm` serves it as one module). Or from npm:

```sh
npm install @conversationjs/element
```

```js
import '@conversationjs/element'; // defines <conversation-player>
```

## In your framework

**Angular:** a standalone component with `CUSTOM_ELEMENTS_SCHEMA`.

```ts
import { Component, CUSTOM_ELEMENTS_SCHEMA } from '@angular/core';
import '@conversationjs/element';

@Component({
    selector: 'app-session-replay',
    schemas: [CUSTOM_ELEMENTS_SCHEMA],
    template: `<conversation-player src="/conversations/session.jsonl" theme="light"></conversation-player>`,
})
export class SessionReplayComponent {}
```

**Vue:** tell Vue's compiler the tag is a custom element, once, in `vite.config.ts`:
`vue({ template: { compilerOptions: { isCustomElement: (tag) => tag === 'conversation-player' } } })`.

```vue
<script setup lang="ts">
import '@conversationjs/element';
</script>

<template>
    <conversation-player src="/conversations/session.jsonl" theme="light"></conversation-player>
</template>
```

**Svelte:**

```svelte
<script lang="ts">
    import '@conversationjs/element';
</script>

<conversation-player src="/conversations/session.jsonl" theme="light"></conversation-player>
```

**React 19 and later:** import `@conversationjs/element/react`. It defines the element, as the main entry does, and
declares its tag for React's JSX, so TypeScript knows its attributes, properties and events:

```tsx
import '@conversationjs/element/react';

export default function SessionReplay() {
    return <conversation-player src="/conversations/session.jsonl" rows={12} loop />;
}
```

React 19 sets a property where the element has one (`rows`, `loop`, `autoplay`, `log`, `source`), an attribute
otherwise, and listens to the element's events under their own names: `onended`, `ontimeupdate`, `onplay`, `onpause`.
The attributes on by default take the string `"false"` (`chrome="false"`): React removes an attribute given `false`.

Which React each package supports:

|                                                     | React 18      | React 19 and later |
| --------------------------------------------------- | ------------- | ------------------ |
| `@conversationjs/react` (`<TranscriptPlayer>`)      | yes           | yes                |
| `@conversationjs/element` (`<conversation-player>`) | through a ref | yes, as is         |

React 18 passes a custom element only string attributes; its properties and events need a ref. There, use
[`@conversationjs/react`](https://www.npmjs.com/package/@conversationjs/react)'s `<TranscriptPlayer>`, which draws
the same terminal.

The example app's **Get the code** page writes all of these for your session and options, with a player playing
them; its **Live preview** link runs the code itself, your edits included, at
[play.conversationjs.dev](https://play.conversationjs.dev). `@conversationjs/element/code` is that generator
(`elementCode({ framework, log, props })`, `framework` one of `html`, `react`, `vue`, `angular`, `svelte`), and
`elementAttributes({ log, props })` gives the attributes that code writes, as `[name, value]` pairs, for a page that
draws its own player beside the code.

## Attributes

| Attribute                                                      | Meaning                                                                                                                            |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `src`                                                          | The log's URL; with `follow`, it's read as it grows                                                                                |
| `server`, `session`                                            | A live session from [`@conversationjs/server`](https://www.npmjs.com/package/@conversationjs/server) (`session` empty: the newest) |
| `window-title`                                                 | The window's title (`title` is HTML's own: a tooltip over the whole element)                                                       |
| `theme`, `rows`, `dir`, `label`                                | `dark`/`light`, rows of transcript (18), `ltr`/`rtl`/`auto`, the accessible name                                                   |
| `chrome`, `scrollback`, `show-tokens`, `expandable`            | On by default; `="false"` turns one off                                                                                            |
| `speed`, `history`, `start-at`                                 | Playback speed (1), `animate`/`instant`/a number of turns, where to start (ms of playback)                                         |
| `loop`, `show-thinking`, `show-restart`                        | Off by default; present turns one on                                                                                               |
| `show-controls`                                                | Off by default; a ⋯ button beside play/pause opens search through the session (Ctrl+F or Cmd+F inside the player)                  |
| `autoplay`, `reduced-motion`                                   | `autoplay="false"` starts paused; `reduced-motion="ignore"` plays under the reader's setting                                       |
| `play-label`, `pause-label`, `restart-label`, `controls-label` | The title bar's buttons, for translation                                                                                           |

Under `prefers-reduced-motion` it starts paused on the finished session, settled, unless told to ignore it.

## Controlling it, as a media element

```js
const player = document.querySelector('conversation-player');
player.pause();
player.seek(28_000); // ms of playback; playing or paused stays as it was
player.addEventListener('timeupdate', () => console.log(player.position, player.duration));
```

- **Methods:** `play()`, `pause()`, `toggle()`, `restart()`, `seek(ms)`, `skipToEnd()`.
- **Properties:** `position` (setting it seeks), `duration`, `playing`, `paused`, `status` (`idle`, `loading`,
  `playing`, `paused`, `waiting`, `ended`, `error`), `meta` (the session's title, model…), `live`, `error`, `player`
  (core's `Player`); and every attribute (`theme`, `startAt`, `loop`…).
- **Events:** `play`, `pause`, `timeupdate` (a few times a second while playing, and on a seek), `loadeddata`,
  `ended`, `error`.
- **Other sources:** `player.log = text` (a log's text), `player.source = fromFile(file)` (any source from
  `@conversationjs/core`), `player.client = client` (one `TranscriptClient` shared by several live players).

## Theming

The terminal is drawn in the element's shadow root, so the page's CSS doesn't reach inside, except through its part:

```css
conversation-player::part(terminal) {
    --cvj-accent: #2f7de1;
    --cvj-font-size: 12px;
}
```

Every `--cvj-*` property of the stylesheet (`@conversationjs/core/terminal.css`) can be set there.

## Extending it

`@conversationjs/element/class` exports the class without defining the tag, to register a subclass, or the element
under another name (`defineConversationPlayer('my-player')`). `sourceForUrl(url, follow)` is how `src` is read; override
it to read a private log with headers, from a cache, or from files the page already holds:

```js
import { ConversationPlayerElement } from '@conversationjs/element/class';
import { fromText } from '@conversationjs/core';

customElements.define(
    'conversation-player',
    class extends ConversationPlayerElement {
        sourceForUrl(url, follow) {
            const cached = myCache.get(url);
            return cached ? fromText(cached, url) : super.sourceForUrl(url, follow);
        }
    },
);
```

## How it's made

Built on `@conversationjs/core`, with a terminal drawn in plain DOM (`TerminalView`) that a test holds to the same DOM
as the React `Terminal`, and `Playback`, which drives the player on animation frames by the React hook's rules. Both are
exported, for drawing the terminal yourself. The design: `docs/design/web-component.md`.
