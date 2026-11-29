# Redaction: what a viewer may not see (CVJ-29)

Status: **draft, waiting on the user's answers** (the questions at the end). Nothing is built yet.

## Why

Two uses, one mechanism:

1. **An existing conversation, shared.** Turn a session log into a copy that can be shown to others, committed as an
   example, or published as a replay, without the secrets, the personal details and the bulk the player never shows.
   The user's own log (`examples/e01fbb94-….jsonl`, untracked) is the first case.
2. **A live view, shared.** `conversationjs serve --redact` streams sessions to a viewer who shouldn't see everything.

Both need the same answer to "what may leave", so it's one redactor in `@conversationjs/core`, used by the server and
by a CLI command.

## What a real log holds

A survey of the user's log (structure and counts only: 16.7 MB, 4,651 lines, 21 record types):

- **Records the player never reads, carrying the most sensitive data:**
    - `session-owner`: account and organization ids;
    - `file-history-snapshot` and `file-history-delta`: backups of edited files;
    - `api-request`, `api-request-blob` and `api-request-shape`: the raw API requests, which repeat the messages
      (about 2.3 MB together);
    - `pr-link` (repository URLs), `data-flow-records`, `cost-state`, `queue-operation` and others.
- **Fields the player never reads, inside records it does:**
    - `toolUseResult.originalFile`: an edited file's whole content, before the edit;
    - `toolUseResult.content`;
    - `wireToolInputs`, `serverClassifierContext`, `requestId`, `organizationUuid`.
- **What the player shows, which can still hold secrets:**
    - tool inputs and results (2.6 MB of `tool_result` blocks, 3 MB of `toolUseResult`), thinking (1 MB), text;
    - 1.7 MB of pasted images (screenshots).
- **Pattern hits:**
    - 7,023 home-directory paths;
    - 160 email addresses;
    - 3 `key=value` secret candidates;
    - none of the well-known key formats (Anthropic, GitHub, AWS, JWT, private keys) in this log, which tells us nothing
      about the next one.

So masking patterns alone would leak: the files, the account ids, the images. The design starts from an allow-list.

## The design

### 1. Keep only what the player reads (allow-list)

`core` defines **the viewable projection**, one table beside the parser:

- the record types the parser and stats use:
    - `user`, `assistant`;
    - `system` with the subtypes the parser reads (`turn_duration`, `compact_boundary`, `local_command`, `init`);
    - `ai-title`, `custom-title`, `summary`;
    - `result`, for headless runs;
- per type, the fields they read (`type`, `uuid`, `parentUuid`, `timestamp`, `message`, `isSidechain`, `cwd`, …);
- inside `toolUseResult`, only what the presenters use: `structuredPatch`, `stdout`, `stderr`, `interrupted`,
  `numLines`, `numFiles`, `file` (its line counts, not its content), `type`, `mode`, `bytes`, `code`, `status`, the
  sub-agent totals, … Never `originalFile` or `content`.

Everything else is dropped. A record that drops out entirely becomes nothing (no line).

A test keeps the table honest: for each fixture, **the parser's events from the redacted log equal its events from the
original**, apart from the masked text. If the parser starts reading a new field, that test fails until the table says
whether the field may leave.

### 2. Mask what's left (patterns)

Inside the kept strings:

- **Built-in secrets:**
    - Anthropic, OpenAI, GitHub, GitLab, Slack, Stripe, AWS and Google keys;
    - JWTs and PEM private keys;
    - `Authorization: Bearer …`;
    - `password=` / `token=` / `api_key=` style pairs;
    - URLs with credentials (`https://user:pass@…`).
- **Personal details, on by default:**
    - email addresses;
    - the home directory (`/home/<name>` and `/Users/<name>`, which become `~`);
    - the user's name from the log's paths.
- **The user's own:** `--mask <regex>`, repeatable, and `--mask-file` (one pattern per line).

What replaces a match says what it was: `[redacted: email]`, `[redacted: github-token]`. The same value gets the same
stand-in throughout a log (`[redacted: email 1]`, `[redacted: email 2]`), so a conversation that mentions one address
three times still reads as one address. Masking runs on the strings, not on the raw line, so the JSON stays valid and
the record still parses and plays.

### 3. Drop more, if asked (levels)

Some views shouldn't carry even the visible bulk. Options, each off by default unless the question below decides
otherwise:

- `images`: pasted images become `[redacted: image, 240 KB]`;
- `thinking`: thinking blocks become `[redacted: thinking]`;
- `tool-results`: tool output becomes `[redacted: tool result, 12 KB]` (the call and its input stay);
- `tool-inputs`: commands, file paths and edits become `[redacted: tool input]`.

The marker is ordinary text in the record, so the terminal shows it where the content was. That meets "the redaction is
visible in the view" with no change to the player.

### 4. Where it runs

- **`@conversationjs/core`:**
    - `redactRecord(record, policy)` returns the record, or `undefined` if it drops out;
    - `createRedactor(policy)` returns a stateful line redactor, which keeps the same stand-ins across a log;
    - both are pure and isomorphic (no Node APIs), so a browser can redact a file before uploading it, too.
- **`conversationjs redact <log> [-o out.jsonl]`:**
    - takes the options above and redacts a session and its sub-agents' logs;
    - prints to stderr what it removed and masked, as counts per kind, so the result can be reviewed before it's
      shared.
- **`@conversationjs/server`, option `redact`, CLI `serve --redact`:**
    - The Hub redacts each line once per shared tail, not once per viewer, before any transport sees it. That covers
      WebSocket, SSE and sub-agents alike.
    - The catalog's `cwd` and `title` go through the same masks. `project`, a folder name made from a path, is masked
      the same way.
    - **Offsets stay the source file's.** Resume tokens still work, but a `lines` message's text is no longer
      `offset − previous offset` bytes long. `protocol.ts` and the client get a line saying so, and nothing in the
      client relies on it today.
    - `GET /v1/sessions/:id/log` serves the redacted lines without `Range`. A byte range of the original would bypass
      the redaction.

### What it can't promise

Pattern masking is best effort: a secret in an unknown format, or split across lines of output, gets through. The
allow-list removes what the player doesn't need, and the levels remove whole kinds of content, but someone should read a
redacted log before publishing it. The docs and the CLI's summary say so.

## Plan (cards)

Split as the user asked earlier ("each one will go as a separate issue"), after the questions are answered:

1. **core:** the viewable projection and its parity test.
2. **core:** masking (built-in patterns, stand-ins, custom patterns) and the levels.
3. **server and CLI:** `conversationjs redact`.
4. **server:** `serve --redact` (Hub, catalog, `/log`).
5. **Optional:** a redacted, trimmed copy of the user's log as a committed example, if the user wants one (question
   5).

## Questions for the user

1. **Which use first?** The offline `conversationjs redact` (an existing conversation, shared) or the live
   `serve --redact`? Recommended: offline first. It's the case you have, and the live one reuses everything it builds.
2. **What does the default remove?** Recommended:
    - the allow-list;
    - secrets;
    - emails;
    - the home directory;
    - images, because screenshots are where the unexpected hides.

    Thinking, tool results and tool inputs stay unless asked.

3. **Stand-ins:** numbered markers (`[redacted: email 1]`) or realistic fakes (`user1@example.com`)? Recommended:
   numbered markers, so a reader can't mistake them for real data.
4. **Redacted `/log` endpoint:** serve the redacted lines without byte ranges (recommended), or refuse it while
   redaction is on?
5. **Your log:** do you want a redacted copy committed, as an example or a demo replay? If so, where (`examples/`,
   `fixtures/`), and is the full 16.7 MB fine, or should it be trimmed to some turns? Your log stays uncommitted either
   way.
