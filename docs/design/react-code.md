# React code: a session's component code, with a live, editable preview (CVJ-46)

Status: **done** (2026-11-30): CVJ-47 to CVJ-51, merged into `development` as PR #8. What building changed is under
"Built".

**The preview moved (2026-12-08, CVJ-99):** the site's Get the code no longer runs code. Its preview (the runner, the
HTML preview, the page's player, the sidebar's transport) is an app of its own, the live code preview at
[play.conversationjs.dev](https://play.conversationjs.dev), in the repository `sdlctools/sdlctools-conversationjs-live-code-preview`;
the page links there with its options. What follows about running the code describes that app; the site's own preview
is now the library's player drawn from the options (CVJ-104). See
[`live-code-preview.md`](live-code-preview.md).

## What it is

The GIF export gives a picture of a session. This gives **the code**: what a developer pastes into their own React app to
show the same session as a playing terminal. A page in the example app, beside Export GIF, shows:

- the install line (`npm install @conversationjs/react`);
- the component's code: its imports, where the log comes from (the user's `<uuid>.jsonl` at a path in their project) and
  the component with the options chosen on the page;
- a live preview of that code.

Changing an option changes the code and the preview. **Editing the code changes the preview too:** the page runs the
edited code. The user's words: "we are providing component code, which is like a piece of code which shows how to
create same terminal with React component… while we're changing the options we are seeing how the component is being
changed. It could be really cool if we can change the component code and it will be changed inside the terminal."

## Decisions (the user, 2026-11-30)

1. **Edited code runs.** The browser compiles the edited TSX and renders it, as a playground does. Any edit works, your
   own JSX around the player included; the options don't try to read the code back.
2. **The log is loaded either way, selectable:** `fromUrl('/conversations/<uuid>.jsonl')` with the file in the site's
   `public/` folder (any framework, loaded at runtime), or a bundled import,
   `import log from './conversations/<uuid>.jsonl?raw'` (Vite; other bundlers need a raw loader).
3. **The generator is published,** so any site (a docs site, a landing page) can offer "get the code".
4. **Three forms:** `TranscriptPlayer` (one component), `useTranscriptPlayer` + `Terminal` (your own controls), and a
   live session (`useLiveSession`, read from `@conversationjs/server`).
5. **The sub-tasks merge into `feature/CVJ-46-react-code` without asking,** each when it's done and checked, as for
   CVJ-37; the user reviews the whole at the end.
6. **The editor is CodeMirror 6,** in the example app only.
7. **An option changed after hand edits regenerates the code** as one undoable edit (Ctrl+Z brings the edits back),
   with a note that the code was edited.
8. **The live form's preview, without the dev server's sessions,** says so and how to start them; it doesn't fake a
   live session.
9. **A seek bar on the terminal and a start position** (2026-11-30, CVJ-50): "add this slider with conversation
   position… in React component… not this big… Should be on the terminal because of the pause and play button there,
   but you decide." Built as `TranscriptPlayer`'s `showSeekBar` (a 96 px slider and the time in the title bar, before
   the buttons; still while a live log is followed) and `startAt` (ms of playback) on the hook and the component;
   the page has a Seek bar checkbox and a Start at slider as long as the loaded log.
10. **Player controls in the sidebar, play/pause on the terminal** (2026-11-30, CVJ-51), replacing decision 9's seek
    bar: "we need to add player controls just like in regular MP3 playing application… full player control in the
    sidebar and just play pause in the terminal. And also don't move from pause to play if I touch the slider." The
    page's Preview section has restart, play/pause, skip to the end, a seek bar and the time; seeking keeps play or
    pause; "Start here" writes the position into the code (`startAt`). `TranscriptPlayer`'s `showSeekBar` is gone
    (never released); `startAt` stays.

## Built

- **CVJ-47 (2026-11-30):** `reactCode()` in `@conversationjs/react/code`, as below, with these changes from the draft:
  the code is laid out as **Prettier with its defaults** lays it out (double quotes, 2 spaces, 80 columns), so pasting
  it into a project leaves nothing to reformat; a test holds ~400 generated files (every form, loading and a spread of
  props, titles of every length) to Prettier's output and typechecks all of them against the packages. The live form
  uses `TranscriptPlayer` (its pause button keeps moving content stoppable), and the hook form puts its own buttons
  beside the `Terminal`. The defaults are exported constants (`TERMINAL_DEFAULTS`, core's `PLAYER_DEFAULTS`…). The
  `code` entry has no `'use client'`, so a server component can call it.
- **CVJ-48 (2026-11-30):** the runner in `examples/react-demo/src/react-code/` (`runner.ts`, `CodePreview.tsx`), as
  below, except: `fromUrl` and `?raw` imports read the page's logs as text (`fromText`), not through Blob URLs: no URL
  to revoke, and jsdom can test it. The example app has a vitest project of its own (jsdom); its test runs every
  generated form on the sample.
- **CVJ-49 (2026-11-30):** the page at `#react`, as below. Also: the folder in the log's path is a field (default
  `conversations`), and the file name is the log's session id; the page is loaded lazily, so sucrase and CodeMirror
  stay out of the player's bundle (241 kB; the page is 724 kB on its own); the settings grid now keeps long fields
  inside the panel on every page. Checked in Chrome, in development and in the production build: options change the
  code and the preview; a hand edit runs; Ctrl+Z after an option change brings the edit back; a compile error keeps
  the last preview; the hook form (RTL) and the live form's note.
- **CVJ-50 (2026-11-30):** decision 9. `startAt` waits until the log has reached it (a log that arrives in pieces
  seeks once it's long enough; one that ends short starts at its end); restart and loop go back to 0; under
  `prefers-reduced-motion` the settled end still wins. The hook form gets a range input of its own. `formatClock` in
  core ("0:28") replaces the player page's own clock.
- **CVJ-51 (2026-11-30):** decision 10. Moving decision 9's Start at slider rewrote the code, and the preview, a new
  component, started playing again: that was the pause-to-play jump. Now the preview's `useTranscriptPlayer` and
  `TranscriptPlayer` are the library's own, wrapped to report their controls to the page (`react-code/bridge.ts`); the
  sidebar drives the player through that, and a re-run of the code (an option, an edit) resumes where the reader
  left the last one, the same position, playing or paused. A new log starts as the code says. Code that shows no
  `TranscriptPlayer` or `useTranscriptPlayer` runs as it is, and the sidebar says it has nothing to drive.

## Proposed design

### The generator: `@conversationjs/react/code`

A subpath of `@conversationjs/react`, not a package of its own: it describes that package's components, so a new prop
and the code that sets it change in the same place, and a test can typecheck the generated code against the package's
own types (below). It's pure string building, with no dependencies and no React at runtime, so importing it costs a page
nothing else.

```ts
import { reactCode } from '@conversationjs/react/code';

const { code, install, files } = reactCode({
    form: 'player', //                 'player' | 'hook' | 'live'
    load: 'url', //                    'url' | 'import' (not for 'live')
    log: '/conversations/0f3c…e1.jsonl', // 'url': a URL on the site; 'import': a path from the component's file
    props: { theme: 'light', rows: 24, speed: 2, loop: true, dir: 'auto', title: '~/app — claude' },
    name: 'SessionReplay', //          the component's name
});
// code: the .tsx file; install: 'npm install @conversationjs/react';
// files: what the user puts where ('public/conversations/0f3c…e1.jsonl').
```

- **Only what differs from the defaults is written.** The defaults live in one place: the components' defaults (now
  inline in `Terminal`'s and `TranscriptPlayer`'s parameters) move into exported constants that the components and the
  generator both read, so they can't drift apart.
- **The props it knows:** the `Terminal`'s (`title`, `theme`, `rows`, `dir`, `chrome`, `scrollback`, `showTokens`,
  `expandable`, `label`) and the player's (`speed`, `loop`, `autoPlay`, `history`, `showThinking`, `reducedMotion`,
  `showRestart`). Function-valued options (`tools`) stay out: the page can't offer them.
- **Strings are written as JavaScript strings**, escaped, so a title in Arabic or with quotes comes out as typed.
- **The source is stable without `useMemo`:** for `'url'` it is a module-level `const source = fromUrl(…)`; for
  `'import'` the log's text, which `source` takes as is.
- **The live form** connects to the server (`useTranscriptClient('/__conversationjs/v1/ws')`) and plays the newest
  session (`useLiveSessions`), or the session id given; a comment says how to run the server (`npx conversationjs
serve`, or the Vite plugin). There is no log file to place.
- **A comment over the log's path** says to mask secrets before publishing it (`npx conversationjs-redact`).

The three forms, for `{ theme: 'light', speed: 2 }`:

```tsx
// form: 'player', load: 'url'
import { TranscriptPlayer, fromUrl } from '@conversationjs/react';
import '@conversationjs/react/styles.css';

// public/conversations/0f3c…e1.jsonl (mask secrets first: npx conversationjs-redact)
const source = fromUrl('/conversations/0f3c…e1.jsonl');

export default function SessionReplay() {
    return <TranscriptPlayer source={source} theme="light" speed={2} />;
}
```

```tsx
// form: 'hook', load: 'import'
import { Terminal, useTranscriptPlayer } from '@conversationjs/react';
import '@conversationjs/react/styles.css';
import log from './conversations/0f3c…e1.jsonl?raw';

export default function SessionReplay() {
    const { frame, playing, toggle } = useTranscriptPlayer(log, { speed: 2 });
    return <Terminal frame={frame} theme="light" actions={<button onClick={toggle}>{playing ? 'Pause' : 'Play'}</button>} />;
}
```

```tsx
// form: 'live'
import { Terminal, useLiveSession, useLiveSessions, useTranscriptClient, useTranscriptPlayer } from '@conversationjs/react';
import '@conversationjs/react/styles.css';

// Needs @conversationjs/server on this site: npx conversationjs serve, or conversationsVitePlugin() in development.
export default function LiveSession() {
    const client = useTranscriptClient('/__conversationjs/v1/ws');
    const { sessions } = useLiveSessions(client);
    const source = useLiveSession(client, sessions[0]?.id);
    const { frame } = useTranscriptPlayer(source, { history: 1, speed: 2 });
    return <Terminal frame={frame} theme="light" />;
}
```

### The preview: running the code in the page

In the example app, not published (see the open questions):

- **Compiling:** [sucrase](https://github.com/alangpierce/sucrase) (MIT, small and fast) turns the TSX into JavaScript,
  types stripped, imports turned into `require` calls. It doesn't typecheck, and doesn't need to: the preview runs it as
  it is.
- **Imports, from a fixed table:** `react` and `react/jsx-runtime` (the page's own React), `@conversationjs/react` (the
  page's own copy, so the styles are already there), its `styles.css` (nothing to do), and the log. Anything else is an
  error that names what can be imported.
- **The log, as virtual files:** the page holds the loaded log (the sample, or a dropped file) under the path the code
  shows. The bundled import gets its text. `fromUrl` from the preview's `@conversationjs/react` looks the URL up in
  the same table first (a Blob URL), so the code shown is the code that runs, path included. Editing the path in the
  code to one the page doesn't have gives the same "not found" a real site would.
- **Rendering:** the module's default export, inside an error boundary. A compile error shows its line and column
  under the editor; a runtime error shows in place of the preview. While typing (300 ms after the last key), the
  last version that worked stays on screen.
- **Safety:** the code runs in the page (`new Function`), like any playground. It runs only what's in the editor: the
  page never loads code from its URL or from anywhere else, so a link can't run code in a visitor's page. A site with a
  Content Security Policy needs `'unsafe-eval'` for the preview; a sandboxed iframe is the way out if that matters later.
  (2026-12-08: a repository scanner rated the library's repository critical for this line, and the preview moved to
  an app of its own: [`live-code-preview.md`](live-code-preview.md).)

### The page: `#react` in the example app

- **Source:** the sample or a dropped log, as on Export GIF. The path in the code defaults to
  `/conversations/<sessionId>.jsonl` (the log's session id, which is its file name in `~/.claude/projects/…`), and is a
  field the user can change.
- **Options:** the form, how the log is loaded, and the props above, grouped as on Export GIF.
- **Code:** an editor (CodeMirror 6, MIT, with TSX highlighting) with Copy and Download (`SessionReplay.tsx`), the
  install line and where the log goes.
- **Preview:** the running code, beside or under the editor.
- **Options after hand edits:** changing an option regenerates the code as one undoable edit (Ctrl+Z brings the hand
  edits back), and a note says the code was edited by hand.
- **The live form's preview** needs the dev server's sessions (`npm run dev:sessions`, or `scripts/simulate-session.mjs`
  with `CONVERSATIONJS_PROJECTS_DIR`); without them, the preview says so and how to start them. Reading the user's real
  sessions stays opt-in, as everywhere else.

### Checks

- **The generated code typechecks:** a test writes every form × load × a spread of props to a temporary folder and
  runs `tsc` on it against the packages' types. A new prop the generator writes wrongly fails there.
- **The generated code runs:** in jsdom, each form compiled by the preview's compiler renders a terminal from the
  sample.
- **Only non-defaults are written,** and strings round-trip (quotes, backslashes, Arabic, emoji).
- **In Chrome:** each option changes the code and the preview; an edit to the code changes the preview; a broken edit
  shows its error and keeps the last preview.

## Proposed split into issues

Created in Jira 2026-11-30 as sub-tasks of CVJ-46, each on `feature/CVJ-n-…` merged into `feature/CVJ-46-react-code`:

1. **CVJ-47: the defaults as constants and the generator**, `@conversationjs/react/code`, with the typecheck test.
2. **CVJ-48: the preview's runner:** compile, the import table, virtual files, the error boundary; with the jsdom test.
3. **CVJ-49: the page:** options, editor, preview, copy and download, `#react`; checked in Chrome.

Then the docs: the react README's "Get the code" section, `ARCHITECTURE.md`.

## Open questions (for the user)

1. ~~The sub-tasks' branches~~ Answered: as for CVJ-37 (decision 5).
2. ~~The editor~~ Answered: CodeMirror 6 (decision 6).
3. ~~Options after hand edits~~ Answered: regenerate as one undoable edit (decision 7).
4. ~~The live form's preview~~ Answered: a note saying how to start the sessions (decision 8).
5. **The runner, published later?** For now it stays in the example app; it can move to a package if a docs site wants
   the whole playground and not only the code. Not blocking.
