/**
 * @conversationjs/redact — a Claude Code session log made safe to share.
 *
 * docs/design/redaction.md: a pipeline step, not part of the server. Every
 * string in every record is masked by the secret rules (and the user's own
 * patterns); a match becomes `[redacted: <rule> N]`. Optionally, only what
 * the player reads is kept (`viewableOnly`) and thinking is emptied
 * (`drop: ['thinking']`). Platform-neutral.
 */
export { createRedactor, customRule, DROPS, redactLog, type Drop, type Redactor, type RedactOptions, type RemovedCount, type RuleCount } from './redactor';
export { VIEWABLE_RECORDS } from './viewable';
export { SECRET_RULES, entropy, looksSecret, looksSecretName, type SecretRule } from './rules';
