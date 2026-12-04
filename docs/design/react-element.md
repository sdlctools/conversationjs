# React with the component or the Web Component (CVJ-89)

Status: **agreed** (2026-12-05), building.

## What it is

React apps had one way in: `@conversationjs/react`'s `<TranscriptPlayer>`. The Web Component, `<conversation-player>`,
works in React too, fully from React 19, but Get the code never wrote it, and only the element's README said so. The
user: "when we show in React both examples with component and with element", and a table of which React versions each
supports, where a React developer picks.

|                                                     | React 17 and lower | React 18      | React 19 and later |
| --------------------------------------------------- | ------------------ | ------------- | ------------------ |
| `@conversationjs/react` (`<TranscriptPlayer>`)      | no                 | yes           | yes                |
| `@conversationjs/element` (`<conversation-player>`) | no                 | through a ref | yes, as is         |

Why the lines fall there: the React package's hooks use `useSyncExternalStore` (React 18). React 18 passes a custom
element only string attributes; properties (`log`, `source`, `client`) and the element's events need a ref. React 19
sets a property when the element has one, and attaches listeners for its events.

This changes decision 3 of [web-component.md](web-component.md) ("the code page's React tab keeps generating
`TranscriptPlayer`, not the element"): the React tab now offers both.

## Decisions (the user, 2026-12-05)

1. **A switch on the React tab, one at a time:** "React component · React 18+" and "Web Component · React 19+". One
   editor and one preview, as now; the preview runs whichever is picked, the reader's edits included.
2. **The version table goes where React developers pick:** on the React tab of Get the code, in both packages'
   READMEs, and in [`docs/how-to/play-on-a-web-page.md`](../how-to/play-on-a-web-page.md).
3. **The element package declares the tag for React's JSX**, so the generated code has no boilerplate. It lives in a
   subpath, `@conversationjs/element/react`, which also registers the element: one import, as for the main entry. Not
   in the main entry: augmenting `react`'s types where React isn't installed (a Vue or Angular project) is a type
   error unless the project skips library checks.

## How

- **The generator.** `elementCode({ framework: 'react' })` in `@conversationjs/element/code` (decision 3 of
  [react-code.md](react-code.md): the generators are published). A `.tsx` component with a default export, as
  `reactCode` writes it: `import "@conversationjs/element/react";`, then the element with the same attributes as in
  HTML. Numbers are written as numbers (`rows={12}`); a `false` stays the string `"false"`, because React removes an
  attribute set to `false`, and the element reads a missing `chrome` as on. The forms are a log file and a live
  session; the hook form is React's alone.
- **The types.** `@conversationjs/element/react`'s declaration adds `conversation-player` to `React.JSX`'s intrinsic
  elements: React's HTML attributes (`className`, `style`, `ref` to a `ConversationPlayerElement`) plus the element's
  attributes and properties.
- **The preview.** The React preview's `require` knows `@conversationjs/element` and `@conversationjs/element/react`:
  both are the page's own element, already registered. The page's element subclass (which reads the logs the page
  holds) now reports to the preview's bridge itself, when it connects and disconnects, so the same code serves the
  HTML preview and an element that React renders.
- **The page.** The switch shows on the React tab only; the table above the preview, on that tab, whichever is picked.
  The element's form offers a log file or a live session; the log is fetched from the site, as in HTML.

## Not now

- **A React 18 recipe for the element** (a ref, `addEventListener`): the table says "through a ref", and the React
  component is the answer there.
- **Bundling the log with the element** (`log={text}` from a `?raw` import): React 19 would set the property, but one
  way in (the URL) is enough until someone asks.
