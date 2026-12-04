# Mask the secrets in a log before you share it

A session log holds everything the session saw: code, paths, anything pasted, sometimes keys and passwords. It also
holds what the conversation never shows: your account and organisation ids, the raw API requests, backups of the
files Claude edited. Mask a copy before it goes on a page, into a repository, a pull request or a GIF, and never share
the original.

Masking is best effort: read the result before you share it.

## On your machine

`conversationjs-redact` ([`@conversationjs/redact`](../../packages/redact)):

```sh
npx --yes -p @conversationjs/redact@0.1 conversationjs-redact session.jsonl -o masked.jsonl \
    --mask "$HOME" --viewable-only --drop thinking
```

It masks keys, tokens, passwords and the other secrets it recognises as `[redacted: <rule> N]`, and prints what it
took out and what it masked.

| Option               | What it does                                                                                |
| -------------------- | ------------------------------------------------------------------------------------------- |
| `--mask <regex>`     | also masks what your pattern matches (names, customers, internal hosts); repeatable         |
| `--mask-file <file>` | one such pattern per line                                                                   |
| `--emails`           | masks email addresses                                                                       |
| `--home`             | shows home folders (`/home/<name>`, `/Users/<name>`) as `~`                                 |
| `--viewable-only`    | keeps only what the player reads: no account ids, API requests, file backups or attachments |
| `--drop <what>,…`    | takes out `thinking`, `images`, `tool-results` or `tool-inputs`                             |
| `--keep <value>`     | never masks this exact value (a false alarm); repeatable                                    |
| `--skip <rule>,…`    | turns built-in rules off (`--rules` lists them)                                             |

Use `--viewable-only` and `--drop thinking` for anything published: the session plays the same. Running the command
again on the masked file changes nothing. In code, `redactLog(text)` does the same (the package's README).

## Online, on conversationjs.dev

[Redact](https://conversationjs.dev/redact) does it in your browser; the log is never uploaded:

1. Open the log, or drop it on the page.
2. Tick what to take out (all the player doesn't show, Claude's thinking, images, tool results, tool inputs) and what
   to mask (email addresses, home folders, each secret rule, your own patterns).
3. Read the findings, every value it masked, with where it shows in the session; untick a false alarm to keep it.
4. Download the masked copy. **The same, as a command** gives the `conversationjs-redact` line that repeats your
   choices.
