# @conversationjs/redact

Makes a Claude Code session log safe to share. Every secret found in it becomes `[redacted: <rule> N]`, and the log
stays a valid log, so it still plays in [conversationjs](https://github.com/sdlctools/conversationjs) or anywhere else.
Use it before you upload or host a conversation, or open the log in [Redact](https://conversationjs.dev/redact), the
same redactor as a page: tick what to mask or take out, and inspect each finding before you download the result. Watching your own sessions live on your own machine needs no
redaction, so the server doesn't use it. The design is in `docs/design/redaction.md`.

```sh
npx conversationjs-redact session.jsonl -o session.redacted.jsonl
npx conversationjs-redact session.jsonl -o public.jsonl --viewable-only --drop thinking   # to publish
npx conversationjs-redact session.jsonl --mask 'Project Falcon' --mask 'acme-\d+' > shared.jsonl
cat session.jsonl | npx conversationjs-redact - > shared.jsonl
npx conversationjs-redact --rules       # what it looks for
```

A summary of what was masked goes to stderr:

```
Redacted 4651 lines:
  github-token            3 matches, 2 values
  secret-assignment       2 matches, 1 value
Masking is best effort: read the result before you share it.
```

## For a log you publish: `--viewable-only` and `--drop thinking`

A session log holds much more than the conversation: your account and organisation ids (`session-owner`), the raw API
requests, backups of the files Claude edited, attachments. Masking secrets leaves all of that in.

- **`--viewable-only`** keeps only the records and fields the player and its stats read. The conversation plays
  exactly as before (the same lines, timings and stats, checked on 1,214 real logs), and a log is typically a quarter
  of its size. Images keep their place, not their data. Where a dropped record held the session's first or last
  moment, a record with only that time stands in for it (`{"type":"system","timestamp":…,"subtype":"redacted"}`).
- **`--drop thinking`** empties the assistant's thinking blocks. They stay in place, without their text or
  signature. The player hides thinking unless `show-thinking` is on.

## More to take out, or to mask

- **`--emails`** masks email addresses (`[redacted: email 1]`); `git@github.com:…` is a remote, not an address.
- **`--home`** shows home folders as `~`: `/home/ann/app` becomes `~/app`, in paths and in the session's folder, so
  the player still shows paths relative to the project.
- **`--keep <value>`** (repeatable) never masks that exact value, for a false alarm; **`--skip <rule>,…`** leaves
  built-in rules out.
- **`--drop images,tool-results,tool-inputs`** (any of them, with `thinking`):
    - `images`: the image data goes, the player still shows `[Image #1]`;
    - `tool-results`: what tools returned becomes `[redacted: tool result]`, and only their figures stay ("Read 48
      lines", "Found 3 files");
    - `tool-inputs`: every string a tool call was given becomes `[redacted: tool input]` (commands, paths, edits).

The summary says what they took out:

```
Took out:
  2210 attachment records
   412 api-request records
     1 session-owner records
    52 thinking blocks
Redacted 1874 lines: …
```

A custom tool presenter in the player sees only the fields the built-in ones read. Running the command again on its
own output changes nothing.

## What it finds

- **Known formats:** keys that providers issue with a fixed prefix:
    - Anthropic, OpenAI, GitHub, GitLab, Slack (tokens and webhooks), Stripe, AWS, Google, npm and Hugging Face keys;
    - JSON Web Tokens;
    - PEM private key blocks.
- **Context:** a secret with no recognizable format, found by what surrounds it:
    - the credential after `Bearer` or `Basic`;
    - the password in `scheme://user:password@host`;
    - a value assigned to a secret-sounding name (`API_KEY=…`, `"password": "…"`, `client_secret: …`);
    - the value after a secret-sounding flag (`--token …`).

    Only the value is masked, and it has to look like a secret. Placeholders (`${TOKEN}`, `<your key>`,
    `process.env.KEY`), numbers, paths and code (`tokens: estimateTokens(text)`) are left alone. So are counts of model
    tokens (`max_tokens`, `inputTokens`), the commonest "token" in a coding agent's log.

- **Your own:** `--mask <regex>` (repeatable) and `--mask-file <file>` (one pattern per line). Their matches are marked
  `custom`.

The same value gets the same number throughout a log, so a key that turns up five times reads as one key. Every string
in every record is masked, after the record is parsed, so the JSON stays valid. A line where nothing matched is written
out byte for byte.

**Masking is best effort.** A secret in an unknown format, with nothing around it that says it's one, gets through. Read
a redacted log before you publish it.

## As a library

Platform-neutral, with no Node APIs and no dependencies, so a web page can redact a file before uploading it:

```ts
import { createRedactor, redactLog } from '@conversationjs/redact';

const { log, summary, removed } = redactLog(text, { masks: ['Project Falcon'], viewableOnly: true, drop: ['thinking'] });

const redactor = createRedactor({ viewableOnly: true, emails: true, home: true, drop: ['images'] }); // line by line, for a stream
const safe = redactor.line(line); // '' when the record is dropped: leave it out
const last = redactor.end(); // at the end: a last line to write, or ''
redactor.summary(); // [{ rule: 'github-token', matches: 3, values: 2 }]
redactor.removed(); // [{ what: 'session-owner records', count: 1 }, { what: 'thinking blocks', count: 52 }]
```

`VIEWABLE_RECORDS` lists the record types `viewableOnly` keeps, and their fields.

For a page where someone reviews what was masked:

- **`keep`**: values never masked, exactly as matched: `createRedactor({ keep: ['not-a-secret-1234'] })`.
- **`findings: true`**: `redactor.findings()` (and `redactLog(…).findings`) lists each masked value once: its rule,
  its marker, the value, how many times it occurred, and its first occurrence's output line, record uuid and the text
  around it, masked.
- **`exactPattern(text)`**: a pattern for `masks` that matches exactly that text, for masking what the user selected.

`SECRET_RULES` holds the built-in rules. Pass `rules` to use your own set.
