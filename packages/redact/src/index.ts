/**
 * @conversationjs/redact — a Claude Code session log made safe to share.
 *
 * docs/design/redaction.md: a pipeline step, not part of the server. Every
 * string in every record is masked by the secret rules (and the user's own
 * patterns); a match becomes `[redacted: <rule> N]`. Optionally: emails and
 * home folders masked, only what the player reads kept (`viewableOnly`),
 * thinking, images, tool results or inputs taken out (`drop`), values kept,
 * and each finding recorded. Platform-neutral.
 */
export {
    createRedactor,
    customRule,
    exactPattern,
    redactLog,
    type Finding,
    type Redactor,
    type RedactOptions,
    type RemovedCount,
    type RuleCount,
} from './redactor';
export { DROPS, TOOL_INPUT_MARKER, TOOL_RESULT_MARKER, type Drop } from './drops';
export { EMAIL_RULE, HOME_RULE, SECRET_RULES, entropy, looksSecret, looksSecretName, type SecretRule } from './rules';
export { VIEWABLE_RECORDS } from './viewable';
export { redactInWorker, type RedactInWorkerOptions, type RedactWorkerLike } from './browser/redactInWorker';
export { handleRedact, type RedactResult, type WorkerRedactOptions } from './browser/handler';
