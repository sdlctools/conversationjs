# The redaction page: a log masked in the browser, live (CVJ-79)

Status: **agreed 2026-12-04** (the user's answers are decisions 4 to 6).

## What it is

The user's words (2026-12-04): "Can we make online widget for conversation reducting? Like I will upload the
conversation just like we're doing with player, and then I will check boxes what I want to leave or what I want to
drop. Then it would being updated real time, and I can inspect what's done."

A page on conversationjs.dev where a session log is opened (dropped or picked, as on the player page), redacted with
the options the user ticks, played as the result, inspected finding by finding, and downloaded. It is the command
(`conversationjs-redact`) with its output in view: the same library, the same options.

**Nothing leaves the browser.** The site is static (GitHub Pages) and has no server to send a log to; the file is read
by the page and redacted in a Web Worker. The page says so beside the file picker, since "upload" is what people fear.

## Decisions (the user, 2026-12-04)

1. **Before the 0.1.3 release.** The release waits for this page, so the site and the packages ship it together.
2. **Categories and each finding.** Checkboxes for the options and the rules, and per finding: a masked value can be
   kept (a false alarm), and text can be masked that no rule found.
3. **A site page, with the logic in `@conversationjs/redact`.** What another page would need (findings with their
   context, values to keep, redaction in a worker) goes into the library; the page is the site's. An embeddable
   component can come later.
4. **"Redact", at `/redact`,** in the menu after Export GIF.
5. **The rest of CVJ-36 in this story** (emails, home folders, dropping images, tool results and tool inputs), so the
   page has every option from the start (CVJ-84, CVJ-85; their design is in `redaction.md`).
6. **Select to mask** is in this story.

## The page

`/redact`, "Redact" in the menu after Export GIF.

- **Open a log:** drop a `.jsonl` on the page, or pick one; the sample session until then. Beside it: "Your log stays
  in this browser: nothing is uploaded."
- **What to take out** (checkboxes), with what each removed beside it:
    - **Only what the player shows** (`viewableOnly`): on by default. "Took out 2,210 attachment records, 1
      session-owner record, …".
    - **Claude's thinking** (`drop: ['thinking']`): on by default.
    - **Images, tool results, tool inputs** (`drop`): off by default.
- **What to mask:**
    - **Secrets:** one checkbox per rule (Anthropic keys, GitHub tokens, passwords in assignments, …), each with its
      count in this log; a rule with no match is listed, unticked or not, greyed.
    - **Email addresses** and **home folders as `~`** (`emails`, `home`): on by default here, since the page is for
      publishing (the command keeps them off, as decided for CVJ-29).
    - **Your own:** one pattern per line (a JavaScript regular expression, as `--mask`). When the log's `cwd` shows
      a home folder, a one-click suggestion adds it.
- **The result, live:** every change runs the redactor again (debounced, the previous run cancelled), and the player
  beside the options reloads the result at the same position. The terminal shows the markers where values were
  masked (`[redacted: github-token 1]`).
- **Inspect:** under the player, two tabs.
    - **Findings:** each masked value once, by rule: its marker, how many times it occurs, and a line of context around
      its first occurrence, masked. Its checkbox is ticked (masked); unticking it keeps that value everywhere (it
      goes to the keep list). "Show" reveals the value itself, hidden by default so a shared screen doesn't show it.
      Clicking a finding moves the player to where it first occurs.
    - **Taken out:** the records dropped, by type, and the thinking blocks emptied.
- **Mask what no rule found:** select text in the terminal, then "Mask this" adds it, exact, to your own patterns.
- **Download:** `<name>.redacted.jsonl`, the result as shown. The summary line above it: lines, size before and after,
  values masked.
- **The command to repeat it:** below the options, the `npx … conversationjs-redact` line with the same options and
  patterns, to run it again on a newer log of the same session or in a script.

## The library (`@conversationjs/redact`)

- **`keep`:** `createRedactor({ keep: ['…'] })`, exact values never masked. A match whose value is in it is left as it
  is, and not counted.
- **Findings:** `createRedactor({ findings: true })` records each masked value once:
  `{ rule, marker, value, count, first: { line, uuid?, context } }`, where `line` is the output line, `uuid` the
  record's, and `context` up to 40 characters each side, as masked. `redactor.findings()` returns them in order of
  first occurrence. Off by default: the command doesn't need them, and holding every value costs memory.
- **In a worker:** `redactInWorker(log, options, { signal })`, from the package's main entry, runs `redactLog` in a
  module Worker built beside it (`dist/worker.js`) and resolves to `{ log, summary, removed, findings }`; aborting
  ends the worker. Options cross by structured clone, so rules go by id. The same pattern as
  `@conversationjs/export`'s `exportGif` (first planned as a `/browser` subpath; one entry, as export has, is
  simpler).

## The player's part (`@conversationjs/core`)

Moving to a finding needs the player's position of a record: a `seekTo(eventId)` (or the position of an event) on the
`Player`, if what it has (`seek(ms)`, `events`) doesn't already give it. To check when building.

## Limits

- **Size.** The whole log is read into memory, twice (original and result). Measured with the command, a 50 MB log is
  the target for a rerun under two seconds; larger logs work, slower. `viewableOnly` shrinks the result to about a
  quarter first.
- **Masking is best effort,** here too: the page says it under the download button.

## Checks

- The library: `keep`, findings and their context, in Node tests; the worker entry with a fake worker, as export's.
- The page, in jsdom with a made-up log with planted secrets: opening it, ticking a rule off, keeping a value, adding a
  pattern, the download's content, and axe. It renders with no file during the static build (no `window` in render).

## Cards (sub-tasks of CVJ-79)

- **CVJ-80:** the library: `keep`, findings.
- **CVJ-81:** `redactInWorker`, and the worker beside the package's entry.
- **CVJ-82:** the page.
- **CVJ-83:** docs: the redact README, For agents (the page for people who would rather click), Publish a skill (a
  link to the page), `ARCHITECTURE.md`.

- **CVJ-84, CVJ-85** (under CVJ-36): `--emails` and `--home`; `--drop images,tool-results,tool-inputs`.
