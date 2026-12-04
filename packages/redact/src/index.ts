/**
 * @conversationjs/redact — a Claude Code session log made safe to share.
 *
 * docs/design/redaction.md: a pipeline step, not part of the server. Every
 * string in every record is masked by the secret rules (and the user's own
 * patterns); a match becomes `[redacted: <rule> N]`. Platform-neutral.
 */
export { createRedactor, customRule, redactLog, type Redactor, type RedactOptions, type RuleCount } from './redactor';
export { SECRET_RULES, entropy, looksSecret, looksSecretName, type SecretRule } from './rules';
