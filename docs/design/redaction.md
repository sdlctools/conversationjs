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

## Cards

- **CVJ-35:** the package, the secret rules, custom patterns, the command, and its summary.
- **CVJ-36:** the optional layers above.
- **Later:** maybe a redacted copy of the user's log as an example (decision 5).
