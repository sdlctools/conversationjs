/*
  The secret rules (docs/design/redaction.md, "How secrets are detected").

  Two kinds:
    - known formats: a provider's fixed prefix and shape, so a match is a
      secret with very few false alarms;
    - context: a value with no recognizable format, found by what surrounds it
      (`Bearer …`, `https://user:…@`, `API_KEY=…`). Only the value is masked,
      and it must pass `looksSecret`, so `token=${GITHUB_TOKEN}` and
      `password: required` are left alone.

  Every pattern is global. Context patterns have two groups: what to keep,
  then the secret; anything after the secret in the match is kept too.
  Quantifiers are bounded, so a long string can't make a pattern backtrack
  for long.
*/

export interface SecretRule {
    /** The name in the marker, `[redacted: <id> N]`, and in the summary. */
    id: string;
    /** What it finds, in a few words. */
    description: string;
    /** Global. With `context`, group 1 is kept and group 2 is the secret. */
    pattern: RegExp;
    /** A context rule: the secret is group 2, and must pass `looksSecret`. */
    context?: boolean;
    /** Group 1 holds a name (`API_KEY=`, `--token `), which must pass `looksSecretName`. */
    named?: boolean;
    /** What replaces a match, instead of a numbered marker (`home`: `~`). */
    replace?: (match: string) => string;
}

/** Shannon entropy in bits per character: how random a string looks. */
export const entropy = (value: string): number => {
    const counts = new Map<string, number>();
    for (const char of value) counts.set(char, (counts.get(char) ?? 0) + 1);
    let bits = 0;
    for (const count of counts.values()) {
        const p = count / value.length;
        bits -= p * Math.log2(p);
    }
    return bits;
};

// Values that stand for a secret rather than being one: variables, templates, examples, earlier markers.
const PLACEHOLDER =
    /^(?:\$|%|\{|<|\[redacted|\*{3}|x{4}|X{4}|\.{3}|…|process\.env|import\.meta\.env|os\.environ|env\.|secrets\.|vars\.|(?:your|my|the|some|example|sample|dummy|fake|test|placeholder|changeme|redacted|null|undefined|none|true|false)(?:\b|\d+$))/i;

// Code, not a secret: a call (`estimateTokens(`), an index (`match[0]`), a member access (`usage.input_tokens`), an arrow, optional chaining.
const CODE = /[A-Za-z_$][\w$]*[([]|^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)+|=>|\?\.|\?\?/;

/**
 * Whether a value found by a context rule is likely a real secret: long
 * enough, random enough, and not a placeholder, a number, a path, code or a
 * plain identifier (`password: required`, `token: config.token`).
 */
export const looksSecret = (value: string): boolean => {
    if (value.length < 6 || PLACEHOLDER.test(value)) return false;
    if (/^\d+$/.test(value) || /^[/~.]/.test(value) || CODE.test(value)) return false;
    // An identifier or a member access with no digits: code, not a secret.
    if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:\(\)?)?$/.test(value) && !/\d/.test(value)) return value.length >= 24 && entropy(value) >= 4;
    return entropy(value) >= (value.length >= 20 ? 3 : 2.5);
};

// With "token", words that make it a count of model tokens (`max_tokens`, `inputTokens`, `formatResumeToken`), not a credential.
const NOT_A_CREDENTIAL =
    /^(?:input|output|max|min|cache|cached|creation|read|thinking|prompt|completion|total|num|count|counts|pre|post|format|parse|resume|context|budget|reasoning|usage|limit|estimate|next|prev|page|cancel|cancellation|lexer|tokenizer|design|css)$/;

/**
 * Whether a name found by a context rule names a secret: `GITHUB_TOKEN`,
 * `access_token`, `authToken` do; `tokens`, `max_tokens`, `inputTokens` and
 * `formatResumeToken` (model tokens, a function) don't.
 */
export const looksSecretName = (name: string): boolean => {
    const words = name
        .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
        .toLowerCase()
        .split(/[^a-z0-9]+/)
        .filter(Boolean);
    if (!words.some((word) => /^(?:token|tokens)$/.test(word))) return true;
    if (words.includes('tokens')) return false;
    return !words.some((word) => NOT_A_CREDENTIAL.test(word));
};

// Characters a secret value runs over in a context rule: up to a quote, a space or a closing bracket.
const VALUE = String.raw`([^\s"'\x60,;)}\]>]{6,512})`;
const SECRET_NAME = String.raw`(?:api[_-]?key|apikey|secret|passw(?:or)?d|passwd|pwd|token|auth[_-]?key|access[_-]?key|private[_-]?key|credentials?|client[_-]?secret)`;

export const SECRET_RULES: readonly SecretRule[] = [
    {
        id: 'private-key',
        description: 'a PEM private key block',
        pattern: /-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----[\s\S]{1,16384}?-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----/g,
    },
    { id: 'anthropic-key', description: 'Anthropic API and admin keys (sk-ant-…)', pattern: /\bsk-ant-[A-Za-z0-9_-]{20,400}/g },
    {
        id: 'openai-key',
        description: 'OpenAI keys (sk-proj-…, sk-svcacct-…, sk-admin-…, legacy sk-…)',
        pattern: /\bsk-(?:(?:proj|svcacct|admin)-[A-Za-z0-9_-]{20,400}|[A-Za-z0-9]{40,200}(?![A-Za-z0-9_-]))/g,
    },
    {
        id: 'github-token',
        description: 'GitHub tokens (ghp_, gho_, ghu_, ghs_, ghr_, github_pat_)',
        pattern: /\b(?:gh[pousr]_[A-Za-z0-9]{36,255}|github_pat_[A-Za-z0-9_]{50,255})(?![A-Za-z0-9_])/g,
    },
    { id: 'gitlab-token', description: 'GitLab personal access tokens (glpat-…)', pattern: /\bglpat-[A-Za-z0-9_-]{20,100}/g },
    { id: 'slack-webhook', description: 'Slack incoming webhook URLs', pattern: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9_/-]{20,200}/g },
    { id: 'slack-token', description: 'Slack tokens (xoxb-, xoxp-, xoxa-, …)', pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,250}/g },
    { id: 'stripe-key', description: 'Stripe secret and restricted keys (sk_live_…, rk_test_…)', pattern: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{16,250}/g },
    { id: 'aws-access-key', description: 'AWS access key ids (AKIA…, ASIA…)', pattern: /\b(?:AKIA|ASIA|ABIA|ACCA)[A-Z0-9]{16}(?![A-Z0-9])/g },
    { id: 'google-api-key', description: 'Google API keys (AIza…)', pattern: /\bAIza[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])/g },
    { id: 'npm-token', description: 'npm access tokens (npm_…)', pattern: /\bnpm_[A-Za-z0-9]{36}(?![A-Za-z0-9])/g },
    { id: 'huggingface-token', description: 'Hugging Face tokens (hf_…)', pattern: /\bhf_[A-Za-z0-9]{30,64}(?![A-Za-z0-9])/g },
    { id: 'jwt', description: 'JSON Web Tokens (eyJ….eyJ….…)', pattern: /\beyJ[A-Za-z0-9_-]{8,4096}\.eyJ[A-Za-z0-9_-]{8,8192}\.[A-Za-z0-9_-]{8,1024}/g },
    {
        id: 'auth-header',
        description: 'the credential after Bearer or Basic',
        pattern: /\b((?:Bearer|Basic)[ \t]+)([A-Za-z0-9._~+/=-]{16,4096})/g,
        context: true,
    },
    {
        id: 'url-password',
        description: 'the password in a URL (scheme://user:password@host)',
        pattern: /\b([a-z][a-z0-9+.-]{1,20}:\/\/[^\s:/@"'<>]{1,100}:)([^\s@/"'<>]{1,200})(?=@)/gi,
        context: true,
    },
    {
        id: 'secret-flag',
        description: 'the value after a secret-sounding command-line flag (--token …, --password=…)',
        pattern: new RegExp(String.raw`(--[\w-]{0,30}?${SECRET_NAME}[\w-]{0,30}(?:=|[ \t]+)["']?)${VALUE}`, 'gi'),
        context: true,
        named: true,
    },
    {
        id: 'secret-assignment',
        description: 'a value assigned to a secret-sounding name (API_KEY=…, "password": "…", client_secret: …)',
        pattern: new RegExp(String.raw`(["']?\b[\w.-]{0,40}?${SECRET_NAME}[\w.-]{0,40}["']?[ \t]*(?::=|=>|[:=])[ \t]*["']?)${VALUE}`, 'gi'),
        context: true,
        named: true,
    },
];

/** Optional (`--emails`): email addresses. `git@host`, an SSH remote, isn't one. */
export const EMAIL_RULE: SecretRule = {
    id: 'email',
    description: 'email addresses',
    pattern: /(?<![\w.%+-])(?!git@)[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}(?![\w-])/g,
};

/**
 * Optional (`--home`): home folders, as `~`. `/home/<name>`, `/Users/<name>` and `C:\Users\<name>` in paths, and the
 * dash-encoded form of Claude Code's own folder names (`-home-<name>-`, a name of letters and digits). macOS's
 * `/Users/Shared` isn't anyone's home.
 */
export const HOME_RULE: SecretRule = {
    id: 'home',
    description: 'home folders (/home/<name>, /Users/<name>, C:\\Users\\<name>), shown as ~',
    pattern: /(?:\/(?:home|Users)\/|\b[A-Za-z]:\\Users\\)(?!Shared(?![\w.-]))[\w.-]{1,64}(?![\w.-])|-(?:home|Users)-[A-Za-z0-9]{1,64}-/g,
    replace: (match) => (match.startsWith('-') ? '-~-' : '~'),
};
