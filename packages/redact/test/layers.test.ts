import { finalFrame, scriptToJsonl } from '@conversationjs/core';
import { describe, expect, it } from 'vitest';
import { createRedactor, exactPattern, redactLog } from '../src/redactor';
import { TOOL_INPUT_MARKER, TOOL_RESULT_MARKER } from '../src/drops';

/* The optional layers beside --viewable-only (docs/design/redaction.md, "Emails, home folders and the other drops"),
   and what the redaction page needs: values kept, and each finding with its context. */

const KEY = 'ghp_' + 'aZ3kQ9mX2pL7vB4nR8tY1cW6hJ5sD0fG1234';
const line = (record: Record<string, unknown>) => JSON.stringify(record);
const user = (content: unknown, extra: Record<string, unknown> = {}) => line({ type: 'user', uuid: 'u1', message: { role: 'user', content }, ...extra });
const contentOf = (out: string) => (JSON.parse(out) as { message: { content: unknown } }).message.content;

describe('--emails', () => {
    it('masks addresses, not SSH remotes', () => {
        const out = createRedactor({ emails: true }).line(user('mail ann.b@example.co.uk, push to git@github.com:org/repo'));
        expect(contentOf(out)).toBe('mail [redacted: email 1], push to git@github.com:org/repo');
    });

    it('is off by default', () => {
        expect(createRedactor().line(user('ann@example.com'))).toBe(user('ann@example.com'));
    });
});

describe('--home', () => {
    it('shows home folders as ~, in paths, cwd and Claude Code folder names', () => {
        const redactor = createRedactor({ home: true });
        const out = JSON.parse(
            redactor.line(user('read /home/ann/app/a.ts and C:\\Users\\bob\\x; see ~/.claude/projects/-home-ann-app/1.jsonl', { cwd: '/Users/ann/app' })),
        ) as { cwd: string; message: { content: string } };
        expect(out.cwd).toBe('~/app');
        expect(out.message.content).toBe('read ~/app/a.ts and ~\\x; see ~/.claude/projects/-~-app/1.jsonl');
        expect(redactor.summary()).toEqual([{ rule: 'home', matches: 4, values: 4 }]);
    });

    it('leaves /Users/Shared alone, and the player shows paths as before', () => {
        expect(createRedactor({ home: true }).text('/Users/Shared/x')).toBe('/Users/Shared/x');
        const log = scriptToJsonl({
            cwd: '/home/ann/app',
            turns: [{ prompt: 'Read it', steps: [{ tool: 'Read', input: { file_path: '/home/ann/app/src/a.ts' }, result: 'x', lines: 3 }] }],
        });
        const lines = (jsonl: string) => finalFrame(jsonl).committed.map((l) => l.spans.map((span) => span.text).join(''));
        expect(lines(redactLog(log, { home: true }).log)).toEqual(lines(log));
    });
});

describe('keep', () => {
    it('leaves a value as it is, and uncounted', () => {
        const redactor = createRedactor({ keep: [KEY], emails: true });
        const out = redactor.line(user(`${KEY} ann@example.com`));
        expect(contentOf(out)).toBe(`${KEY} [redacted: email 1]`);
        expect(redactor.summary()).toEqual([{ rule: 'email', matches: 1, values: 1 }]);
    });

    it('works for context rules on the secret alone', () => {
        const secret = 'hunter2-Xq9!zP';
        expect(createRedactor({ keep: [secret] }).text(`password=${secret}`)).toBe(`password=${secret}`);
    });
});

describe('findings', () => {
    it('records each value once, with its count, line, uuid and masked context', () => {
        const log = [
            line({ type: 'session-owner', accountUuid: 'x' }),
            user(`use ${KEY} now`),
            line({ type: 'user', uuid: 'u2', message: { role: 'user', content: KEY } }),
        ].join('\n');
        const { findings } = redactLog(log, { findings: true, viewableOnly: true });
        expect(findings).toEqual([
            {
                rule: 'github-token',
                marker: '[redacted: github-token 1]',
                value: KEY,
                count: 2,
                first: { line: 0, uuid: 'u1', context: 'use [redacted: github-token 1] now' },
            },
        ]);
    });

    it('cuts the context to 40 characters each side', () => {
        const long = `${'a'.repeat(60)} ${KEY} ${'b'.repeat(60)}`;
        const [finding] = redactLog(user(long), { findings: true }).findings;
        expect(finding!.first.context).toBe(`…${'a'.repeat(39)} [redacted: github-token 1] ${'b'.repeat(39)}…`);
    });

    it('is empty unless asked for', () => {
        expect(redactLog(user(KEY)).findings).toEqual([]);
    });

    it('masks exactly what the user picked, through exactPattern', () => {
        const picked = 'Acme (EU) Ltd.';
        expect(createRedactor({ masks: [exactPattern(picked)] }).text(`for ${picked} and Acme EU Ltd`)).toBe('for [redacted: custom 1] and Acme EU Ltd');
    });
});

describe('--drop images, tool-results, tool-inputs', () => {
    const image = { type: 'image', source: { type: 'base64', data: 'iVBORw0KGgo' } };

    it('images: blocks keep their type, a Read keeps its size', () => {
        const redactor = createRedactor({ drop: ['images'] });
        expect(contentOf(redactor.line(user([image, { type: 'tool_result', tool_use_id: 't', content: [image] }])))).toEqual([
            { type: 'image' },
            { type: 'tool_result', tool_use_id: 't', content: [{ type: 'image' }] },
        ]);
        const read = JSON.parse(
            redactor.line(
                user([{ type: 'tool_result', tool_use_id: 'r', content: 'x' }], {
                    toolUseResult: { type: 'image', file: { base64: 'AAAA', originalSize: 2048 } },
                }),
            ),
        ) as { toolUseResult: unknown };
        expect(read.toolUseResult).toEqual({ type: 'image', file: { originalSize: 2048 } });
        expect(redactor.removed()).toEqual([{ what: 'images', count: 3 }]);
    });

    it('tool results: content becomes a marker, the figures stay, and the player still counts', () => {
        const log = scriptToJsonl({
            cwd: '/w',
            turns: [
                {
                    prompt: 'Go',
                    steps: [
                        { tool: 'Read', input: { file_path: '/w/a.ts' }, result: 'const secret = 1;\n', lines: 48 },
                        { tool: 'Bash', input: { command: 'cat .env' }, result: 'TOKEN=abc' },
                    ],
                },
            ],
        });
        const { log: out, removed } = redactLog(log, { drop: ['tool-results'] });
        expect(out).not.toContain('const secret');
        expect(out).not.toContain('TOKEN=abc');
        expect(out).toContain(TOOL_RESULT_MARKER);
        expect(removed).toEqual([{ what: 'tool results', count: 2 }]);
        const text = finalFrame(out)
            .committed.map((l) => l.spans.map((span) => span.text).join(''))
            .join('\n');
        expect(text).toContain('Read 48 lines');
    });

    it('tool inputs: every string becomes a marker, but the kind of sub-agent, skill and todo state stay', () => {
        const assistant = line({
            type: 'assistant',
            uuid: 'a1',
            message: {
                id: 'm',
                content: [
                    { type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'cat ~/.ssh/id', timeout: 5 } },
                    { type: 'tool_use', id: 't2', name: 'Agent', input: { subagent_type: 'Explore', prompt: 'find the keys' } },
                    { type: 'tool_use', id: 't3', name: 'TodoWrite', input: { todos: [{ content: 'rotate keys', status: 'completed' }] } },
                ],
            },
        });
        const redactor = createRedactor({ drop: ['tool-inputs'] });
        expect(contentOf(redactor.line(assistant))).toEqual([
            { type: 'tool_use', id: 't1', name: 'Bash', input: { command: TOOL_INPUT_MARKER, timeout: 5 } },
            { type: 'tool_use', id: 't2', name: 'Agent', input: { subagent_type: 'Explore', prompt: TOOL_INPUT_MARKER } },
            { type: 'tool_use', id: 't3', name: 'TodoWrite', input: { todos: [{ content: TOOL_INPUT_MARKER, status: 'completed' }] } },
        ]);
        expect(redactor.removed()).toEqual([{ what: 'tool inputs', count: 3 }]);
    });

    it('running again changes nothing', () => {
        const once = redactLog(user([image, { type: 'text', text: 'x' }]), {
            drop: ['images', 'tool-results', 'tool-inputs', 'thinking'],
            emails: true,
            home: true,
        });
        expect(redactLog(once.log, { drop: ['images', 'tool-results', 'tool-inputs', 'thinking'], emails: true, home: true }).log).toBe(once.log);
    });
});
