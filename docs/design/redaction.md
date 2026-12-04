# Redaction: a log made safe to share (CVJ-29)

Status: **agreed 2026-11-29** (the user's answers are under "Decisions"). Building: CVJ-35 first.

## What it is

**A pipeline step, not a feature of the server.** A session log goes in, and a redacted copy comes out, to be uploaded
or hosted wherever the user likes. The user's words: "Redaction is a part of pipeline. It shouldn't integrate into
other things… you can even make it as external tool. So we could just use it and then upload the redacted
conversation. This is needed only if I want to host my conversation online. If I want to see conversation in real time
on my PC only, so no redaction is needed."

So:

- **A package of its own, `@conversationjs/redact`.**
    - It depends on no other conversationjs package, and nothing else depends on it.
    - Its library is platform-neutral (no Node APIs), so a web page can redact a file in the browser too, before an
      upload or a GIF export.
    - Its command, `conversationjs-redact`, works on files.
- **The server, the client and the player don't change.** Live viewing on one's own machine stays unredacted. Nothing
  in protocol v1 knows about redaction.

## Decisions (the user, 2026-11-29)

1. **The offline tool first.** Everything here is offline: there is no live redaction.
2. **By default only secrets are masked.** Everything else is optional: personal details, the allow-list of what the
   player reads, and dropping images, thinking or tool output.
3. **Markers, not fakes:** `[redacted: github-token 1]`.
4. **No integration** (above).
5. **A redacted copy of the user's log as an example:** maybe later, "after we see how it goes". The log stays
   uncommitted.

## How it works

The redactor reads a log line by line. Each line is a JSON record: it is parsed, every string value in it is masked
(object keys are left alone), and the record is written back as one line. Masking the parsed strings, rather than the
raw line, keeps the JSON valid: a match can't cut through an escape sequence. A line that isn't JSON is masked as plain
text.

What replaces a match says what it was, and the same value gets the same number throughout a run, so a key that turns up
five times reads as one key: `[redacted: anthropic-key 1]`. The marker has no quotes or backslashes, so it is safe
anywhere in a string.

The command prints a summary to stderr, per rule: how many matches, how many distinct values. That's for reviewing the
result before sharing it.

### How secrets are detected

There are three kinds of rule, the way secret scanners such as gitleaks and GitHub's secret scanning work:

1. **Known formats.** Most providers now issue keys with a fixed prefix, so a regular expression finds them with very
   few false alarms:

    | Rule                           | Looks like                                               |
    | ------------------------------ | -------------------------------------------------------- |
    | `anthropic-key`                | `sk-ant-api03-…`, `sk-ant-admin01-…`                     |
    | `openai-key`                   | `sk-proj-…`, `sk-svcacct-…`, `sk-…` (long)               |
    | `github-token`                 | `ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`    |
    | `gitlab-token`                 | `glpat-…`                                                |
    | `slack-token`, `slack-webhook` | `xoxb-…`, `xoxp-…`, `https://hooks.slack.com/services/…` |
    | `stripe-key`                   | `sk_live_…`, `rk_live_…` (and `_test_`)                  |
    | `aws-access-key`               | `AKIA…`, `ASIA…` (20 characters)                         |
    | `google-api-key`               | `AIza…` (39 characters)                                  |
    | `npm-token`                    | `npm_…`                                                  |
    | `huggingface-token`            | `hf_…`                                                   |
    | `jwt`                          | `eyJ….eyJ….…` (three base64url parts)                    |
    | `private-key`                  | a whole `-----BEGIN … PRIVATE KEY-----` block            |

2. **Context.** A secret with no recognizable format can still be found by what surrounds it. Only the value is masked,
   and the context is kept:
    - `Authorization: Bearer <value>`, and `Basic <value>`;
    - a password in a URL: `https://user:<value>@host`;
    - an assignment to a secret-sounding name: `API_KEY=<value>`, `"password": "<value>"`, `client_secret: <value>`,
      `--token <value>`.

3. **Filters against false alarms,** for the context rules only:
    - a value must be at least 8 characters;
    - it must look random enough (Shannon entropy, a measure of randomness);
    - it must not be an obvious placeholder: `${…}`, `$VAR`, `<…>`, `process.env.…`, `xxxx`, `changeme`, `***`, or an
      existing marker.

    `password=hunter2` is masked; `token=${GITHUB_TOKEN}` is not.

What it can't do: a secret in an unknown format, with no telling context (a bare random string in a tool's output),
gets through. Scanning every random-looking string would mask hashes, ids and commit SHAs all over a coding session.
For anything else the user knows is in a log, there is `--mask <regex>` (repeatable) and `--mask-file <file>` (one
pattern per line), whose matches are marked `[redacted: custom 1]`. **Someone should still read a log before
publishing it.** The docs and the summary say so.

### Optional layers (CVJ-36), off by default

- **Personal details:**
    - `--emails`: email addresses become `[redacted: email 1]`;
    - `--home`: `/home/<name>` and `/Users/<name>` become `~` in paths.
- **`--viewable-only`: keep only what the player reads.** A log holds much the player never shows, and some of it is
  the most sensitive part. A survey of the user's log (structure and counts only) found:
    - account and organization ids (`session-owner`);
    - backups of edited files (`file-history-*`, `toolUseResult.originalFile`);
    - the raw API requests, which repeat the messages (`api-request*`, 2.3 MB of 16.7 MB).

    This layer keeps only the record types and fields the parser and presenters use, from one table. A test checks that
    the player's output from a redacted log equals its output from the original.

- **Drops:** `--drop images,thinking,tool-results,tool-inputs`. Each is replaced by a marker that the terminal shows
  where the content was (`[redacted: image, 240 KB]`).

### `--viewable-only` and `--drop thinking`, as built (CVJ-76, CVJ-77)

Built first, before the other layers, because publishing a skill's page needs them (2026-12-04): a log published as
it is carries the owner's account ids. A survey of 1,214 logs (structure and counts only) puts the weight in what the
player never reads: `attachment` records (456 MB), `api-request*` (445 MB), file history, permission modes,
`session-owner`, and on the records it does read, fields such as `requestId`, `promptId` and `entrypoint`.

Decisions (the user, 2026-12-04):

1. **`--viewable-only` keeps thinking; `--drop thinking` removes it.** The player can show thinking
   (`show-thinking`), so it is viewable. One concern per option; publishing uses both.
2. **Checked on real logs:** the parity check also runs, locally and never committed, over the 1,214 logs the user gave
   as test material. Only counts and kinds of mismatch are printed.

How it works:

- **One table, in `viewable.ts`:** for each record type the parser or the stats read, the fields kept. Everything else
  goes: records of other types, and other fields of the kept ones.
    - Records: `user`, `assistant`, `system`; the titles (`custom-title`, `ai-title`, `summary`); the totals the stats
      read (`cost-state`, and `result` and `rate_limit_event` from `claude -p`).
    - `message`: `id`, `role`, `model`, `content`, `stop_reason`, `usage`.
    - **Content blocks keep their place.** The parser names an event after its block's index, so a block is trimmed,
      never removed: `text` keeps its text, `thinking` its text (not its signature), `tool_use` its id, name and input,
      `tool_result` its id, content and error flag. An image keeps only its type, since the player shows a count, not
      pixels. A block of an unknown type keeps only its type.
    - `toolUseResult`: only the fields the built-in presenters read (a diff's hunks, a command's output, counts,
      sizes, durations). Not the file a Read returned, nor the backup of an edited file (`originalFile`).
- **The table lives in `@conversationjs/redact`,** which still depends on no other package. A test parses fixtures
  and the original and filtered logs with `@conversationjs/core` and compares what a reader gets: the final frame
  (every block expanded, thinking shown), the playing time, the session's meta and its stats. A field the player
  starts to read and the table drops fails that test.
- **Custom tool presenters** (`tools` in the player's options) see only these fields. The README says so.
- **`--drop thinking`** empties a thinking block's text and drops its signature (and a `redacted_thinking` block's
  data). The block stays, empty, as Claude Code itself writes redacted thinking, so the token figures stay right.
- **The library:** `createRedactor({ viewableOnly: true, drop: ['thinking'] })`. `line()` still returns a string;
  a record the options drop comes back as `''`, which the command and `redactLog` leave out. `removed()` counts what
  was dropped, per record type, and the thinking blocks emptied, and the command's summary prints it.
- **The session's time span stays.** A dropped record's time can be the session's first or last moment, which the stats'
  wall clock and a last turn's end read. Such a record leaves a stub with only its time,
  `{"type":"system","timestamp":…,"subtype":"redacted"}`: at once when it is earlier than anything written, and at the
  end (`end()` on the redactor) for the latest. A log gains a stub or two at most.
- **Filtering runs before masking,** so the rules scan less.
- **What the real logs showed** (1,214 logs, 2,417 MB down to 647 MB): every final frame was the same from the start. The
  rest came from the session's time span (hence the stubs) and from two flaws in core that the filter exposed: a turn
  ended by its last message took the time of whatever record came next, and a session log whose first record carried
  `session_id` was read as stream-json. Both fixed in core.

### Emails, home folders and the other drops, as built (CVJ-84, CVJ-85)

Built with the redaction page (CVJ-79), which shows every option as a checkbox.

- **`--emails`:** a rule, `email`, outside the default set: `[redacted: email 1]`. `git@host` (an SSH remote) isn't an
  address and is left alone.
- **`--home`:** `/home/<name>`, `/Users/<name>` and `C:\Users\<name>` become `~`, in every string, `cwd` included, so
  paths stay relative to the project and the player shows them as before. The dash-encoded form in Claude Code's own
  folder names (`-home-<name>-`) becomes `-~-`. It is a rule (`home`) whose replacement is `~` instead of a marker, so
  it is counted, kept and listed like the others.
- **`--drop images`:** an image block keeps its type and loses its data, as `--viewable-only` does; so does an image a
  Read returned (`toolUseResult.file.base64`). The player still shows `[Image #1]`.
- **`--drop tool-results`:** a tool result's content becomes `[redacted: tool result]`. Of its structured result
  only the figures stay (numbers, flags, and the short fields the presenters branch on: `type`, `status`, `mode`), so
  the player still says "Read 48 lines" or "Found 3 files", but shows no output, file or diff.
- **`--drop tool-inputs`:** every string in a tool call's input becomes `[redacted: tool input]`: commands, paths,
  edits, questions. The calls and their order stay.
- The design's first idea, a size in the marker (`[redacted: image, 240 KB]`), was left out: one marker per kind reads
  better in the terminal, and the summary has the counts.
- **`keep`** (exact values never masked) and **findings** (each masked value once, with its context): for the page,
  in `redaction-page.md`.

## Cards

- **CVJ-35:** the package, the secret rules, custom patterns, the command, and its summary.
- **CVJ-36:** the optional layers above. Its sub-tasks: CVJ-76 (`--viewable-only`), CVJ-77 (`--drop thinking`),
  CVJ-78 (the conversationjs skill publishes with both), CVJ-84 (`--emails`, `--home`), CVJ-85 (the other drops).
- **Later:** maybe a redacted copy of the user's log as an example (decision 5).
