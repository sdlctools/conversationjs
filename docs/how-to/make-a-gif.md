# Make a GIF of a session

For a README, a pull request, an issue or a chat message: the places where a live player can't go. The GIF shows the
session playing as the conversationjs terminal draws it.

Mask the log first if the GIF is to be shared ([Mask the secrets in a log](mask-a-log.md)).

## On your machine

`conversationjs-export` ([`@conversationjs/export`](../../packages/export)):

```sh
npx --yes -p @conversationjs/export@0.1 conversationjs-export masked.jsonl -o session.gif
```

By default it animates the last 30 turns, the ones before already printed.

| Option                      | What it does                                                               |
| --------------------------- | -------------------------------------------------------------------------- |
| `--turns <n\|all>`          | how many of the last turns are animated (default 30)                       |
| `--theme <dark\|light>`     | the terminal's colours (default dark)                                      |
| `--dir <ltr\|rtl\|auto>`    | the text's direction; `auto` decides line by line (Arabic, Hebrew)         |
| `--cols`, `--rows`          | the terminal's size in cells (default 100 × 22)                            |
| `--speed <x>`, `--fps <n>`  | playback speed (1) and samples per second (10)                             |
| `--font`, `--font-file`     | `dejavu-sans-mono` (default), `jetbrains-mono`, or your own monospace font |
| `--title`, `--no-title-bar` | the window's title (`claude`), or none                                     |
| `--max-mb <n>`              | stops if the GIF grows past n MB                                           |

`--help` lists the rest. Mask and draw in one go:

```sh
npx --yes -p @conversationjs/redact@0.1 conversationjs-redact session.jsonl \
    | npx --yes -p @conversationjs/export@0.1 conversationjs-export - -o session.gif
```

Then reference it: `![What the session shows](session.gif)`. In a web app, `exportGif` does the same in the browser, and
`useGifExport` from [`@conversationjs/react`](../../packages/react) wraps it in a hook.

## Online, on conversationjs.dev

[Export GIF](https://conversationjs.dev/export) draws it in your browser; the log is never uploaded:

1. Open your log (or keep the bundled sample). **Mask secrets first** is on by default, and lists what it masked.
2. Choose what to show (the turns, the speed) and how it looks (theme, direction, font, size, title bar).
3. **Export GIF**, then download it. A few turns make a few MB; a whole working session, tens of MB.
