import { describe, expect, it } from 'vitest';
import { createRedactor, entropy, looksSecret, looksSecretName, SECRET_RULES } from '../src';

// Fake secrets in each provider's shape, built at run time so no scanner mistakes this file for a leak.
const repeat = (alphabet: string, n: number) => Array.from({ length: n }, (_, i) => alphabet[(i * 7 + 3) % alphabet.length]).join('');
const ALNUM = 'aZ3kQ9mX2pL7vB4nR8tY1cW6hJ5sD0fG';
const KEYS: Record<string, string> = {
    'anthropic-key': `sk-ant-api03-${repeat(ALNUM + '_-', 93)}AA`,
    'openai-key': `sk-proj-${repeat(ALNUM + '_-', 64)}`,
    'github-token': `ghp_${repeat(ALNUM, 36)}`,
    'gitlab-token': `glpat-${repeat(ALNUM, 20)}`,
    'slack-token': `xoxb-${repeat('0123456789', 12)}-${repeat(ALNUM, 24)}`,
    'stripe-key': `sk_live_${repeat(ALNUM, 24)}`,
    'aws-access-key': `AKIA${repeat('ABCDEFGHIJKLMNOPQRSTUVWXYZ234567', 16)}`,
    'google-api-key': `AIza${repeat(ALNUM + '_-', 35)}`,
    'npm-token': `npm_${repeat(ALNUM, 36)}`,
    'huggingface-token': `hf_${repeat(ALNUM, 34)}`,
    jwt: `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.${repeat(ALNUM + '_-', 43)}`,
};

const mask = (text: string) => createRedactor().text(text);

describe('the known formats', () => {
    for (const [rule, key] of Object.entries(KEYS)) {
        it(`masks ${rule}, wherever it sits in the text`, () => {
            expect(mask(`export KEY=${key}`)).not.toContain(key);
            expect(mask(`a ${key} b`)).toBe(`a [redacted: ${rule} 1] b`);
        });
    }

    it('masks a whole PEM private key block, across its lines', () => {
        const pem = `-----BEGIN OPENSSH PRIVATE KEY-----\n${repeat(ALNUM, 64)}\n${repeat(ALNUM, 40)}\n-----END OPENSSH PRIVATE KEY-----`;
        expect(mask(`key:\n${pem}\nrest`)).toBe('key:\n[redacted: private-key 1]\nrest');
    });

    it('masks a Slack webhook URL', () => {
        expect(mask(`curl https://hooks.slack.com/services/T0000/B0000/${repeat(ALNUM, 24)}`)).toBe('curl [redacted: slack-webhook 1]');
    });

    it('leaves look-alikes alone', () => {
        for (const text of [
            'sk-ant-short', // too short to be a key
            'ghp_tooshort',
            'the risk-taking task', // "sk-" inside words
            'AKIA in prose',
            'git checkout 3f4e5d6c7b8a9f0e1d2c3b4a5f6e7d8c9b0a1f2e', // a commit SHA
            'uuid 0b9e1f2a-3c4d-4e5f-8a9b-0c1d2e3f4a5b',
            'pk_live_' + repeat(ALNUM, 24), // a publishable key, public by design
        ])
            expect(mask(text)).toBe(text);
    });
});

describe('the context rules', () => {
    it('mask the credential after Bearer and Basic, and keep the header', () => {
        expect(mask(`Authorization: Bearer ${repeat(ALNUM, 32)}`)).toBe('Authorization: Bearer [redacted: auth-header 1]');
        expect(mask('-H "Authorization: Basic dXNlcjpwYXNzd29yZDEyMw=="')).toBe('-H "Authorization: Basic [redacted: auth-header 1]"');
    });

    it('mask the password in a URL, and keep the user and host', () => {
        expect(mask('postgres://app:s3cr3t-Pa55@db.internal:5432/app')).toBe('postgres://app:[redacted: url-password 1]@db.internal:5432/app');
        expect(mask('git clone https://github.com/a/b.git')).toBe('git clone https://github.com/a/b.git');
    });

    it('mask a value assigned to a secret-sounding name, in env files, JSON, YAML and code', () => {
        expect(mask('DB_PASSWORD=hunter22')).toBe('DB_PASSWORD=[redacted: secret-assignment 1]');
        expect(mask('{"client_secret": "Zq8fP2mK9vL4xR7t"}')).toBe('{"client_secret": "[redacted: secret-assignment 1]"}');
        expect(mask('api_key: 9f8e7d6c5b4a3f2e1d0c')).toBe('api_key: [redacted: secret-assignment 1]');
        expect(mask(`const apiKey = '${repeat(ALNUM, 24)}';`)).toBe("const apiKey = '[redacted: secret-assignment 1]';");
    });

    it('mask a credential file’s token, as Claude Code’s session registry writes it', () => {
        expect(mask('{"peerToken":"Zq8fP2mK9vL4xR7tB3nW","procStart":"133066422"}')).toBe(
            '{"peerToken":"[redacted: secret-assignment 1]","procStart":"133066422"}',
        );
    });

    it('mask the value after a secret-sounding flag', () => {
        expect(mask('gh auth login --with-token abc123XYZ789qwe')).toBe('gh auth login --with-token [redacted: secret-flag 1]');
        expect(mask('tool --password=Tr0ub4dor3')).toBe('tool --password=[redacted: secret-flag 1]');
    });

    it('leave placeholders, variables, numbers, paths and plain code alone', () => {
        for (const text of [
            'token=${GITHUB_TOKEN}',
            'API_KEY=$API_KEY',
            'password: <your password>',
            'password: required',
            'apiKey: process.env.API_KEY',
            'const token = config.token;',
            'tokens: estimateTokens',
            '"input_tokens": 1234567',
            'max_tokens=4096',
            'secretFile=/run/secrets/db',
            'password: ********',
            'API_KEY=xxxxxxxxxxxx',
            'token: [redacted: github-token 1]',
            'password=changeme123',
            // Model tokens, the commonest "token" in a coding agent's log
            'tokens: estimateTokens(text.length)',
            'inputTokens: usage.input_tokens ?? 0',
            'max_tokens: 64000a',
            '"cache_creation_input_tokens": "1234abc"',
            'thinkingTokens = Math.round(chars / 4)',
            'const token = formatResumeToken(message);',
            'formatResumeToken: q8Zp3mK9vL4x',
            'resume_long_max_tokens=8kQ2mZ9pX3vL7nB4',
            'const token = match[0];',
        ])
            expect(mask(text)).toBe(text);
    });
});

describe('the filters', () => {
    it('measure randomness', () => {
        expect(entropy('aaaaaaaa')).toBe(0);
        expect(entropy('abcdefgh')).toBe(3);
    });

    it('tell a credential’s name from a count of model tokens', () => {
        for (const name of ['GITHUB_TOKEN', 'access_token', 'authToken', 'token', 'csrf-token', 'API_KEY', 'password', '--with-token'])
            expect(looksSecretName(name)).toBe(true);
        for (const name of ['tokens', 'max_tokens', 'inputTokens', 'formatResumeToken', 'nTOKENS_MAX', 'thinking_token', 'pageToken'])
            expect(looksSecretName(name)).toBe(false);
    });

    it('take a short password with a digit, and refuse a word', () => {
        expect(looksSecret('hunter22')).toBe(true);
        expect(looksSecret('required')).toBe(false);
        expect(looksSecret('aaaaaaa1')).toBe(false);
    });

    it('every rule has a unique id and a global pattern', () => {
        expect(new Set(SECRET_RULES.map((rule) => rule.id)).size).toBe(SECRET_RULES.length);
        for (const rule of SECRET_RULES) expect(rule.pattern.global).toBe(true);
    });
});
