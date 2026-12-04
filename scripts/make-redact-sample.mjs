// Writes the Redact page's sample (CVJ-82, docs/design/redaction-page.md): a made-up Claude Code session with
// something for every option to find, so the page shows findings before anyone opens their own log. Every value in
// it is invented: the home folder, the email address, the password and the token; the AWS key is AWS's own
// documented example (AKIAIOSFODNN7EXAMPLE). Beside the conversation, the records a real log holds and the player
// never shows (an account record with made-up ids, an attachment), for "Only what the player shows".
//   npm run build && node scripts/make-redact-sample.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { scriptToJsonl } from '../packages/core/dist/index.js';

const out = fileURLToPath(new URL('../examples/react-demo/public/redact-sample.jsonl', import.meta.url));
const cwd = '/home/ann/acme-shop';
const sessionId = '5e551011-0000-4000-8000-00000000c0de';
const start = '2026-11-28T10:00:00Z';

const conversation = scriptToJsonl({
    cwd,
    sessionId,
    title: 'Why the order export fails',
    model: 'claude-sonnet-5-5',
    gitBranch: 'fix/order-export',
    start,
    turns: [
        {
            prompt: 'The nightly order export for Acme Shop fails since yesterday. Mail ann.lee@acme-shop.example when you know why.',
            tokens: 1800,
            steps: [
                { think: 'Start with the job and its configuration: a failing export since yesterday points at a credential or an endpoint.', after: 2 },
                { say: "I'll look at the export job and its settings.", after: 1 },
                { tool: 'Read', input: { file_path: `${cwd}/.env` }, result: 'DB_HOST=db.internal\nDB_PASSWORD=Xk29-pQz7-Lm44-vR8t\nAWS_ACCESS_KEY_ID=AKIAIOSFODNN7EXAMPLE\n', lines: 3, after: 2 },
                {
                    tool: 'Bash',
                    input: { command: 'curl -s -H "Authorization: Bearer 3f9a7c21e8b44d0f9a6e5c2b7d1f8e93" https://api.acme-shop.example/v2/orders/export' },
                    result: '{"error":"token expired","expired_at":"2026-11-27T23:59:59Z"}',
                    after: 3,
                    took: 2,
                },
                { say: 'The export token expired yesterday at midnight: the API answers `token expired`. Renew it in the job settings and the export will run again.', after: 2 },
            ],
        },
    ],
});

// What Claude Code writes beside the conversation (made-up ids).
const extras = [
    { type: 'session-owner', accountUuid: '0a0a0a0a-1111-4000-8000-000000000001', organizationUuid: '0b0b0b0b-2222-4000-8000-000000000002', sessionId },
    { type: 'attachment', attachment: { type: 'file', filename: `${cwd}/README.md`, content: '# Acme Shop\nThe shop of Acme.' }, timestamp: start, sessionId },
].map((record) => JSON.stringify(record));

writeFileSync(out, `${extras.join('\n')}\n${conversation}`);
console.log(`wrote ${out}`);
