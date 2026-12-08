# conversationjs

[![npm](https://img.shields.io/npm/v/@conversationjs/element?label=npm&color=d77757)](https://www.npmjs.com/org/conversationjs)
[![tests](https://img.shields.io/github/actions/workflow/status/sdlctools/conversationjs/ci.yml?branch=main&event=push&label=tests)](https://github.com/sdlctools/conversationjs/actions/workflows/ci.yml?query=branch%3Amain+event%3Apush)
[![release](https://img.shields.io/github/v/release/sdlctools/conversationjs?label=release)](https://github.com/sdlctools/conversationjs/releases/latest)

**Claude Code session logs, replayed as a live terminal.** Load a session's JSONL file, from a finished session or from one
still being written, and it plays in the browser the way Claude Code drew it. The prompt is typed, a spinner with a
whimsical verb runs while the agent works, its words stream in, and each tool call blinks until its result lands. The
turn ends on "✻ Churned for 54s".

## What it can do

| You want to                                                                          | With                                                                                                                                                                                                           | How to                                                             |
| ------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Put a session on a web page, playing as a terminal, in plain HTML or any framework   | `<conversation-player>` ([`@conversationjs/element`](packages/element)) or `<TranscriptPlayer>` ([`@conversationjs/react`](packages/react)); [Get the code](https://conversationjs.dev/code) writes it for you | [`play-on-a-web-page.md`](docs/how-to/play-on-a-web-page.md)       |
| Give your Claude Code skill a landing page, with a conversation where Claude uses it | The [skill page template](https://github.com/sdlctools/skill-page-template); the steps are on [Publish a skill](https://conversationjs.dev/publish-a-skill)                                                    | [`publish-a-skill.md`](docs/how-to/publish-a-skill.md)             |
| Mask the secrets in a log before you share it                                        | `conversationjs-redact` ([`@conversationjs/redact`](packages/redact)), or the [Redact](https://conversationjs.dev/redact) page                                                                                 | [`mask-a-log.md`](docs/how-to/mask-a-log.md)                       |
| Make a GIF of a session, for a README, a pull request or a chat                      | `conversationjs-export` ([`@conversationjs/export`](packages/export)), or the [Export GIF](https://conversationjs.dev/export) page                                                                             | [`make-a-gif.md`](docs/how-to/make-a-gif.md)                       |
| See what a session cost: tokens, price, how full the context got                     | `computeStats` ([`@conversationjs/core`](packages/core)); the [player](https://conversationjs.dev) shows them as it plays                                                                                      | [`session-cost.md`](docs/how-to/session-cost.md)                   |
| Show a session live on your page while Claude Code is still writing it               | `conversationjs serve` or the Vite plugin ([`@conversationjs/server`](packages/server)), with `useLiveSession` from `@conversationjs/react`                                                                    | [`follow-a-live-session.md`](docs/how-to/follow-a-live-session.md) |
| Find which log file holds a session                                                  | `conversationjs list --project <folder>` ([`@conversationjs/server`](packages/server))                                                                                                                         | [`find-a-log.md`](docs/how-to/find-a-log.md)                       |

**Or ask your coding agent:** `npx skills add conversationjs.dev` installs the conversationjs skill, which does each of
these for you. The same instructions are on [For agents](https://conversationjs.dev/for-agents).

**Try it at [conversationjs.dev](https://conversationjs.dev):** the player, a GIF export and the code to embed a session
in HTML, React, Vue, Angular or Svelte. Everything runs in your browser; a log you open there is never uploaded.

**Wrote a Claude Code skill?** [Publish a skill](https://conversationjs.dev/publish-a-skill) gives it a landing page of
its own, with a recorded conversation where Claude uses it, published from your GitHub account through the
[skill page template](https://github.com/sdlctools/skill-page-template). The site's [blog](https://conversationjs.dev/blog)
has how conversationjs is built, starting with [the GIF export](https://conversationjs.dev/blog/inside-conversationjs/gif-export).

Inspired by [agent-log-gif](https://github.com/ysamlan/agent-log-gif), which renders session logs to GIFs. This library
does the same thing live, in the DOM, and can follow a log as it grows.

```
packages/core      @conversationjs/core   parser, player, stats, sources (zero dependencies)
packages/react     @conversationjs/react  useTranscriptPlayer hook, <Terminal>, <TranscriptPlayer>
packages/server    @conversationjs/server Node: sessions served live to the browser, Vite plugin, CLI
packages/redact    @conversationjs/redact a log made safe to share: secrets masked (library and CLI)
packages/export    @conversationjs/export a session as an animated GIF, in the browser or on the command line
packages/element   @conversationjs/element <conversation-player>, a Web Component for any framework or plain HTML
examples/react-demo                       the site (conversationjs.dev): the player, export, code, the blog (MDX), Publish a skill
fixtures/                                 a made-up session in Claude Code's exact log format
```

## Quick start (this repo)

```sh
npm install
npm run dev          # the example app on http://127.0.0.1:5180 (your sessions: off)
npm run dev:sessions # the same, opted in to listing and following your own Claude Code sessions
npm test             # Node >= 24 to develop: parser, player, tools, tail server, React
npm run check:packages   # build + publint + are-the-types-wrong
```

**Your own sessions are off by default.** Plain `npm run dev` reads nothing from `~/.claude/projects`. Run
`npm run dev:sessions` to opt in. The page then lists your sessions live, each marked working, waiting or idle, and
streams the one you pick as Claude Code writes it (served to this machine only, never in a build). To try it without
your own sessions, write a made-up one into a stand-in folder:

```sh
npm run build -w @conversationjs/core && node scripts/simulate-session.mjs --dir /tmp/cvj-projects --loop &
CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects npm run dev:sessions
```

## Using it

```tsx
import { useMemo } from 'react';
import { TranscriptPlayer, fromUrl } from '@conversationjs/react';
import '@conversationjs/react/styles.css';

export const Demo = () => {
    const source = useMemo(() => fromUrl('/session.jsonl'), []);
    return <TranscriptPlayer source={source} title="~/app — claude" loop />;
};
```

Following sessions while they run (`@conversationjs/server`):

```ts
// vite.config.ts — serves ~/.claude/projects to the dev server's pages, this machine only.
// Off unless the server is started with CONVERSATIONJS_SESSIONS=1 (or `enabled: true`).
import { conversationsVitePlugin } from '@conversationjs/server';
export default defineConfig({ plugins: [react(), conversationsVitePlugin()] });
```

```tsx
const client = useTranscriptClient('/__conversationjs/v1/ws');
const { sessions } = useLiveSessions(client); // live, each working / waiting / idle
const source = useLiveSession(client, sessions[0]?.id); // its history, then live
const { frame } = useTranscriptPlayer(source, { history: 1 }); // replay the last turn, then follow
return <Terminal frame={frame} />;
```

Or without a dev server: `npx conversationjs serve` (port 4777) and `useTranscriptClient('ws://127.0.0.1:4777/v1/ws')`,
or follow a file picked in Chromium with `fromFileHandle(handle)`.

How it all fits together, with diagrams: [`ARCHITECTURE.md`](ARCHITECTURE.md).

See [`packages/core/README.md`](packages/core/README.md) and [`packages/react/README.md`](packages/react/README.md) for
the API, and [`docs/DESIGN.md`](docs/DESIGN.md) for how it works and why it is packaged this way.

## Packaging, in short

- **Two packages under one npm scope.** `core` is framework-agnostic with no dependencies. `react` depends on it and
  re-exports it, so React users need only one import. A Vue or Svelte binding, or a web component, would be another
  thin package over `core`.
- **ESM only, with `.d.ts`,** built by tsdown. Node ≥ 24 (the packages' minimum) can `require()` ESM, so a CJS build isn't worth the dual
  package hazard.
- **Six packages:** `@conversationjs/core` is browser-safe and runs in Node too, `@conversationjs/react` binds it, and
  `@conversationjs/server` holds the Node-only parts: the session finder, the live streaming server, the Vite plugin and
  the `conversationjs` CLI. That keeps `node:fs` away from browser bundles and lets the server take dependencies.
  `@conversationjs/redact` stands apart: it masks secrets in a log before it's shared (`conversationjs-redact`), and
  nothing else depends on it. `@conversationjs/export` turns a session into an animated GIF, the same frames as the
  `Terminal`, in the browser (`exportGif`, `useGifExport`) or on the command line (`conversationjs-export`); its
  design and trials are in `docs/design/export.md`. `@conversationjs/element` is the same player for every other
  framework and plain HTML, `<conversation-player>` (a Web Component, from npm or a CDN `<script>`); its design is in
  `docs/design/web-component.md`.
- **CSS shipped as a file** (`@conversationjs/react/styles.css`; its source is core's `terminal.css`, which the element adopts into its shadow root), themed with `--cvj-*` custom properties. No CSS-in-JS
  runtime, it is SSR-safe, and it is easy to override.
- **`'use client'`** is at the top of the React bundle, so it works in React Server Component apps (Next.js).
- **`sideEffects`** is set: `false` for core, and only the CSS for react. Bundlers can tree-shake what you don't use.
- Checked with **publint** and **are-the-types-wrong** (`npm run check:packages`).
