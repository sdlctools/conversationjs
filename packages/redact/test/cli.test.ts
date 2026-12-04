import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough, Readable } from 'node:stream';
import { afterAll, describe, expect, it } from 'vitest';
import { run } from '../src/cli';

const dir = mkdtempSync(join(tmpdir(), 'conversationjs-redact-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

const KEY = 'ghp_' + 'aZ3kQ9mX2pL7vB4nR8tY1cW6hJ5sD0fG1234';
const LOG = [JSON.stringify({ type: 'user', text: `key ${KEY}` }), JSON.stringify({ type: 'user', text: 'nothing here' }), ''].join('\n');

const collect = (stream: PassThrough) => {
    const chunks: string[] = [];
    stream.on('data', (chunk: Buffer) => chunks.push(chunk.toString()));
    return () => chunks.join('');
};

const call = async (args: string[], stdinText = '') => {
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    const out = collect(stdout);
    const err = collect(stderr);
    const code = await run(args, { stdin: Readable.from([stdinText]), stdout, stderr });
    return { code, stdout: out(), stderr: err() };
};

describe('conversationjs-redact', () => {
    it('writes the redacted log to a file, and a summary to stderr', async () => {
        const input = join(dir, 'in.jsonl');
        const output = join(dir, 'out.jsonl');
        writeFileSync(input, LOG);
        const result = await call([input, '-o', output]);
        expect(result.code).toBe(0);
        const written = readFileSync(output, 'utf8');
        expect(written).toContain('[redacted: github-token 1]');
        expect(written).not.toContain(KEY);
        expect(written.split('\n')[1]).toBe(LOG.split('\n')[1]);
        expect(result.stderr).toMatch(/Redacted 2 lines:\n {2}github-token +1 match, +1 value\n/);
        expect(result.stderr).toContain('read the result before you share it');
    });

    it('reads stdin and writes stdout with -', async () => {
        const result = await call(['-', '--quiet', '--mask', 'nothing'], LOG);
        expect(result.code).toBe(0);
        expect(result.stdout).toContain('[redacted: github-token 1]');
        expect(result.stdout).toContain('[redacted: custom 1] here');
        expect(result.stderr).toBe('');
    });

    it('takes patterns from a file', async () => {
        const masks = join(dir, 'masks.txt');
        writeFileSync(masks, '# my project\nnothing\n\n');
        const result = await call(['-', '--mask-file', masks, '--quiet'], LOG);
        expect(result.stdout).toContain('[redacted: custom 1] here');
    });

    it('refuses to overwrite its input, a missing log, a bad pattern and unknown options', async () => {
        const input = join(dir, 'same.jsonl');
        writeFileSync(input, LOG);
        expect((await call([input, '-o', input])).code).toBe(2);
        expect(readFileSync(input, 'utf8')).toBe(LOG);
        expect((await call([join(dir, 'missing.jsonl')])).code).toBe(2);
        expect((await call(['-', '--mask', '('])).stderr).toMatch(/Bad --mask/);
        expect((await call(['--nope'])).code).toBe(2);
        expect((await call([])).code).toBe(2);
    });

    it('keeps only what the player reads, and empties thinking, with --viewable-only --drop thinking', async () => {
        const log = [
            { type: 'session-owner', accountUuid: 'acc-1', timestamp: '2026-11-20T09:00:00.000Z' },
            { type: 'user', uuid: 'u1', requestId: 'r1', timestamp: '2026-11-20T09:01:00.000Z', message: { role: 'user', content: 'hi' } },
            { type: 'assistant', uuid: 'a1', message: { id: 'm1', content: [{ type: 'thinking', thinking: 'plan', signature: 's' }] } },
            { type: 'last-prompt', timestamp: '2026-11-20T09:05:00.000Z' },
        ]
            .map((record) => JSON.stringify(record))
            .join('\n');
        const result = await call(['-', '--viewable-only', '--drop', 'thinking'], log);
        expect(result.code).toBe(0);
        const lines = result.stdout.trimEnd().split('\n');
        expect(lines).toEqual([
            JSON.stringify({ type: 'system', timestamp: '2026-11-20T09:00:00.000Z', subtype: 'redacted' }),
            JSON.stringify({ type: 'user', uuid: 'u1', timestamp: '2026-11-20T09:01:00.000Z', message: { role: 'user', content: 'hi' } }),
            JSON.stringify({ type: 'assistant', uuid: 'a1', message: { id: 'm1', content: [{ type: 'thinking', thinking: '' }] } }),
            JSON.stringify({ type: 'system', timestamp: '2026-11-20T09:05:00.000Z', subtype: 'redacted' }),
        ]);
        expect(result.stderr).toMatch(/^Took out:\n {2}1 session-owner records\n {2}1 last-prompt records\n {2}1 thinking blocks\nRedacted 4 lines/);
        expect((await call(['-', '--drop', 'audio'], log)).stderr).toMatch(/--drop takes thinking, images, tool-results, tool-inputs \(got audio\)/);
    });

    it('keeps values and skips rules, as the redaction page does', async () => {
        const log = JSON.stringify({ type: 'user', text: `${KEY} ann@example.com` });
        const kept = await call(['-', '--quiet', '--emails', '--keep', KEY], log);
        expect(kept.stdout).toContain(KEY);
        expect(kept.stdout).toContain('[redacted: email 1]');
        expect((await call(['-', '--quiet', '--skip', 'github-token'], log)).stdout).toContain(KEY);
        expect((await call(['-', '--skip', 'nope'], log)).stderr).toMatch(/--skip takes built-in rules/);
    });

    it('lists its rules', async () => {
        const result = await call(['--rules']);
        expect(result.code).toBe(0);
        expect(result.stdout).toMatch(/^private-key +a PEM private key block$/m);
        expect(result.stdout).toMatch(/^secret-assignment /m);
    });
});
