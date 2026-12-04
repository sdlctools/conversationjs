import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { finalFrame } from '@conversationjs/core';
import { createRedactor, customRule, redactLog } from '../src';

const KEY = 'ghp_' + 'aZ3kQ9mX2pL7vB4nR8tY1cW6hJ5sD0fG1234';
const OTHER = 'ghp_' + 'bY4lR0nZ3qM8wC5oS9uZ2dX7iK6tE1gH5678';

const record = (text: string) =>
    JSON.stringify({ type: 'user', uuid: 'u1', timestamp: '2026-11-29T00:00:00.000Z', message: { role: 'user', content: [{ type: 'text', text }] } });

describe('the redactor', () => {
    it('masks the strings inside a record and keeps it valid JSON', () => {
        const out = createRedactor().line(record(`my key is "${KEY}"\\n and more`));
        const parsed = JSON.parse(out) as { message: { content: { text: string }[] } };
        expect(parsed.message.content[0]!.text).toBe('my key is "[redacted: github-token 1]"\\n and more');
    });

    it('passes a line where nothing matched through byte for byte', () => {
        // Escapes JSON.stringify would write differently: kept, because the line isn't rewritten.
        const line = '{"type":"user","text":"caf\\u00e9 \\/ 1.0","n":1.50}';
        expect(createRedactor().line(line)).toBe(line);
    });

    it('gives the same value the same number, and a new value the next one, across lines', () => {
        const redactor = createRedactor();
        const a = redactor.line(record(`${KEY} then ${OTHER}`));
        const b = redactor.line(record(`again ${KEY}`));
        expect(a).toContain('[redacted: github-token 1] then [redacted: github-token 2]');
        expect(b).toContain('again [redacted: github-token 1]');
        expect(redactor.summary()).toEqual([{ rule: 'github-token', matches: 3, values: 2 }]);
    });

    it('masks a line that is not JSON as text', () => {
        expect(createRedactor().line(`garbage ${KEY}`)).toBe('garbage [redacted: github-token 1]');
    });

    it('masks the user’s own patterns, marked custom', () => {
        const redactor = createRedactor({ masks: ['Project Falcon', /acme-\d+/i] });
        expect(redactor.text('Project Falcon ships ACME-42')).toBe('[redacted: custom 1] ships [redacted: custom 2]');
        expect(() => customRule('a*')).toThrow(/empty/);
        expect(() => customRule('(')).toThrow();
    });

    it('leaves keys alone: only values are masked', () => {
        const out = createRedactor().line(JSON.stringify({ [KEY]: 'x', password: 'hunter22' }));
        expect(out).toBe(JSON.stringify({ [KEY]: 'x', password: 'hunter22' }));
    });
});

describe('a redacted log', () => {
    it('still plays the same when nothing in it matched', () => {
        const log = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');
        const { log: out } = redactLog(log);
        const before = finalFrame(log);
        const after = finalFrame(out);
        expect(after.committedCount).toBe(before.committedCount);
        expect(after.status).toEqual(before.status);
    });

    it('still plays, with the marker where the secret was', () => {
        const log = [
            record(`deploy with ${KEY}`),
            JSON.stringify({
                type: 'assistant',
                uuid: 'a1',
                timestamp: '2026-11-29T00:00:01.000Z',
                message: { id: 'm1', role: 'assistant', model: 'claude-opus-5-5', content: [{ type: 'text', text: `Using ${KEY}.` }], stop_reason: 'end_turn' },
            }),
        ].join('\n');
        const frame = finalFrame(redactLog(log).log);
        const shown = frame.committed
            .slice(0, frame.committedCount)
            .flatMap((line) => line.spans.map((span) => span.text))
            .join('');
        expect(shown).toContain('[redacted: github-token 1]');
        expect(shown).not.toContain(KEY);
    });
});
