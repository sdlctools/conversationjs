# @conversationjs/redact

Makes a Claude Code session log safe to share. Every secret found in it becomes `[redacted: <rule> N]`, and the log
stays a valid log, so it still plays in [conversationjs](https://github.com/sdlctools/conversationjs) or anywhere else.
Use it before you upload or host a conversation. Watching your own sessions live on your own machine needs no
redaction, so the server doesn't use it. The design is in `docs/design/redaction.md`.

```sh
npx conversationjs-redact session.jsonl -o session.redacted.jsonl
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

const { log, summary } = redactLog(text, { masks: ['Project Falcon'] });

const redactor = createRedactor(); // line by line, for a stream
const safe = redactor.line(line);
redactor.summary(); // [{ rule: 'github-token', matches: 3, values: 2 }]
```

`SECRET_RULES` holds the built-in rules. Pass `rules` to use your own set.
