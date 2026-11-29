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

    it('lists its rules', async () => {
        const result = await call(['--rules']);
        expect(result.code).toBe(0);
        expect(result.stdout).toMatch(/^private-key +a PEM private key block$/m);
        expect(result.stdout).toMatch(/^secret-assignment /m);
    });
});
