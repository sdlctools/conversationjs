import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { computeStats, finalFrame, parseTranscript, Player, scriptToJsonl } from '@conversationjs/core';
import { describe, expect, it } from 'vitest';
import { createRedactor, redactLog } from '../src/redactor';

/*
  --viewable-only keeps what a reader of the session gets (docs/design/redaction.md): the same final frame, with every
  block expanded and thinking shown, the same playing time, meta and stats. Checked on made-up logs here; on real ones
  locally, never committed:

    CONVERSATIONJS_PARITY_DIR=<a folder of logs> npx vitest run packages/redact/test/viewable.test.ts

  which prints only counts and the kinds of mismatch.
*/

/** What a reader gets from a log, as plain data. */
const readerView = (jsonl: string) => {
    const frame = finalFrame(jsonl, { showThinking: true });
    const lines = frame.committed.slice(0, frame.committedCount).map((line) => ({ ...line, expanded: line.expand?.() }));
    const player = new Player({ loop: false });
    player.write(jsonl);
    player.end();
    const view = {
        lines,
        status: frame.status,
        tokens: frame.tokens,
        duration: player.duration,
        meta: parseTranscript(jsonl).meta,
        stats: computeStats(jsonl),
    };
    return JSON.parse(JSON.stringify(view)) as Record<string, unknown>;
};

const viewable = (jsonl: string, drop: 'thinking'[] = []) => redactLog(jsonl, { viewableOnly: true, drop, rules: [] });

/** The keys of `a` and `b` whose values differ, one level down for `stats`. */
const differences = (a: Record<string, unknown>, b: Record<string, unknown>): string[] =>
    Object.keys(a).flatMap((key) => {
        if (JSON.stringify(a[key]) === JSON.stringify(b[key])) return [];
        if (key !== 'stats') return [key];
        const sa = a[key] as Record<string, unknown>;
        const sb = b[key] as Record<string, unknown>;
        return Object.keys(sa)
            .filter((sub) => (JSON.stringify(sa[sub]) === JSON.stringify(sb[sub])) === false)
            .map((sub) => `stats.${sub}`);
    });

const SESSION = 'a0000000-0000-4000-8000-000000000000';
const scripted = scriptToJsonl({
    cwd: '/work/stepline',
    sessionId: SESSION,
    turns: [
        {
            prompt: 'Add retries to the import job',
            steps: [
                { think: 'The job lives in src/jobs; read it first.' },
                { say: "I'll read the job." },
                { tool: 'Read', input: { file_path: '/work/stepline/src/jobs/importImages.ts' }, result: 'export const run = () => {};\n', lines: 48 },
                { tool: 'Edit', input: { file_path: '/work/stepline/src/jobs/importImages.ts', old_string: 'run', new_string: 'runWithRetries' }, line: 12 },
                { tool: 'Bash', input: { command: 'npm test' }, result: '12 passed' },
                { agent: 'Check the other jobs', steps: [{ tool: 'Grep', input: { pattern: 'retry' }, result: 'src/a.ts' }], result: 'None retry.' },
                { say: 'Done: retries with backoff, and a test.' },
            ],
        },
        { prompt: 'Thanks', steps: [{ say: 'You are welcome.' }] },
    ],
});

/** What Claude Code writes beside the conversation: none of it is read by the player. */
const extras = [
    { type: 'session-owner', accountUuid: 'acc-1234', organizationUuid: 'org-5678', sessionId: SESSION },
    { type: 'attachment', attachment: { type: 'file', content: 'the whole file' }, timestamp: '2026-11-20T09:00:00.000Z', sessionId: SESSION },
    { type: 'api-request', request: { messages: ['everything again'] }, sessionId: SESSION },
    { type: 'file-history-snapshot', snapshot: { trackedFileBackups: { 'a.ts': 'backup' } } },
    { type: 'last-prompt', lastPrompt: 'Thanks', sessionId: SESSION },
];

/** A real log's extra fields on the records the player reads. */
const decorate = (jsonl: string): string =>
    jsonl
        .split('\n')
        .map((line) => {
            if (!line.trim()) return line;
            const record = JSON.parse(line) as Record<string, unknown>;
            record.requestId = 'req_secret';
            record.entrypoint = 'cli';
            record.permissionMode = 'default';
            const message = record.message as { content?: unknown } | undefined;
            if (Array.isArray(message?.content))
                for (const block of message.content as Record<string, unknown>[]) if (block.type === 'thinking') block.signature = 'sig-opaque';
            if (record.toolUseResult && typeof record.toolUseResult === 'object')
                Object.assign(record.toolUseResult, { originalFile: 'the file before the edit', filePath: '/work/stepline/x.ts' });
            return JSON.stringify(record);
        })
        .join('\n');

const original = [decorate(scripted), ...extras.map((record) => JSON.stringify(record))].join('\n') + '\n';

describe('--viewable-only', () => {
    it('keeps what a reader gets: the final frame, expanded, with thinking; timing; meta; stats', () => {
        const filtered = viewable(original).log;
        expect(differences(readerView(original), readerView(filtered))).toEqual([]);
    });

    it('keeps the made-up sample session as it plays', () => {
        const sample = readFileSync(new URL('../../../fixtures/sample-session.jsonl', import.meta.url), 'utf8');
        expect(differences(readerView(sample), readerView(viewable(sample).log))).toEqual([]);
    });

    it('takes out the ids, requests, backups, signatures and fields no reader needs', () => {
        const filtered = viewable(original).log;
        for (const gone of ['session-owner', 'acc-1234', 'org-5678', 'api-request', 'everything again', 'file-history', 'backup', 'attachment'])
            expect(filtered).not.toContain(gone);
        for (const gone of ['req_secret', 'entrypoint', 'permissionMode', 'sig-opaque', 'originalFile', 'the file before the edit'])
            expect(filtered).not.toContain(gone);
        // What it reads stays: the thinking, the diff, the command's output.
        expect(filtered).toContain('The job lives in src/jobs');
        expect(filtered).toContain('structuredPatch');
        expect(filtered).toContain('12 passed');
    });

    it('keeps blocks in place: an image keeps its type, not its data', () => {
        const record = {
            type: 'user',
            uuid: 'u1',
            message: {
                role: 'user',
                content: [
                    { type: 'image', source: { type: 'base64', data: 'iVBORw0KGgo' } },
                    { type: 'text', text: 'this screen' },
                ],
            },
        };
        const out = JSON.parse(createRedactor({ viewableOnly: true }).line(JSON.stringify(record))) as typeof record;
        expect(out.message.content).toEqual([{ type: 'image' }, { type: 'text', text: 'this screen' }]);
    });

    it('drops a record as an empty line, and counts it', () => {
        const redactor = createRedactor({ viewableOnly: true });
        expect(redactor.line(JSON.stringify(extras[0]))).toBe('');
        expect(redactor.line('not json')).toBe('');
        expect(redactor.removed()).toEqual([
            { what: 'session-owner records', count: 1 },
            { what: 'lines that are not records', count: 1 },
        ]);
        const { log, removed } = viewable(original);
        // No blank line where a record was dropped.
        const blanks = (text: string) => text.split('\n').filter((line) => line === '').length;
        expect(blanks(log)).toBe(blanks(original));
        expect(removed.map((row) => row.what)).toContain('session-owner records');
    });

    it("keeps the session's time span with stubs that carry only a time", () => {
        const at = (minute: number) => `2026-11-20T09:${String(minute).padStart(2, '0')}:00.000Z`;
        const lines = [
            { type: 'attachment', timestamp: at(1) },
            { type: 'user', uuid: 'u1', timestamp: at(2), message: { role: 'user', content: 'hello' } },
            { type: 'attachment', timestamp: at(3) },
            { type: 'last-prompt', timestamp: at(4) },
        ].map((record) => JSON.stringify(record));
        const { log } = viewable(lines.join('\n') + '\n');
        expect(log.split('\n')).toEqual([
            JSON.stringify({ type: 'system', timestamp: at(1), subtype: 'redacted' }),
            lines[1],
            JSON.stringify({ type: 'system', timestamp: at(4), subtype: 'redacted' }),
            '',
        ]);
        // Run again, it changes nothing.
        expect(viewable(log).log).toBe(log);
    });

    it('still masks secrets in what it keeps', () => {
        const key = 'ghp_' + 'aZ3kQ9mX2pL7vB4nR8tY1cW6hJ5sD0fG1234';
        const line = JSON.stringify({ type: 'user', uuid: 'u1', message: { role: 'user', content: `use ${key}` } });
        expect(createRedactor({ viewableOnly: true }).line(line)).toContain('[redacted: github-token 1]');
    });
});

describe('--drop thinking', () => {
    it('empties thinking blocks in place, and the rest plays the same', () => {
        const { log, removed } = viewable(original, ['thinking']);
        expect(log).not.toContain('The job lives in src/jobs');
        expect(removed.at(-1)).toEqual({ what: 'thinking blocks', count: 1 });
        const before = readerView(original);
        const after = readerView(log);
        // Only the thinking line goes: the default player, which hides thinking, sees no difference.
        expect(differences(before, after)).toEqual(['lines']);
        expect(JSON.stringify(finalFrame(log))).toBe(JSON.stringify(finalFrame(original)));
    });

    it('works without --viewable-only, and drops redacted thinking data', () => {
        const record = {
            type: 'assistant',
            requestId: 'kept',
            message: {
                id: 'm1',
                content: [
                    { type: 'thinking', thinking: 'secret plan', signature: 's' },
                    { type: 'redacted_thinking', data: 'opaque' },
                ],
            },
        };
        const redactor = createRedactor({ drop: ['thinking'] });
        const out = JSON.parse(redactor.line(JSON.stringify(record))) as typeof record;
        expect(out.message.content).toEqual([{ type: 'thinking', thinking: '' }, { type: 'redacted_thinking' }]);
        expect(out.requestId).toBe('kept');
        expect(redactor.removed()).toEqual([{ what: 'thinking blocks', count: 2 }]);
    });

    it('refuses what it cannot drop', () => {
        expect(() => createRedactor({ drop: ['audio' as 'thinking'] })).toThrow(/only thinking, images/);
    });
});

const parityDir = process.env.CONVERSATIONJS_PARITY_DIR;

describe.skipIf(!parityDir)('--viewable-only on a folder of real logs (local only)', () => {
    it('plays every log the same', { timeout: 3_600_000 }, () => {
        const files: string[] = [];
        const walk = (dir: string) => {
            for (const name of readdirSync(dir)) {
                const path = join(dir, name);
                if (statSync(path).isDirectory()) walk(path);
                else if (name.endsWith('.jsonl')) files.push(path);
            }
        };
        walk(parityDir!);
        const kinds = new Map<string, number>();
        const examples = new Map<string, string>();
        let same = 0;
        let before = 0;
        let after = 0;
        for (const file of files) {
            const log = readFileSync(file, 'utf8');
            const filtered = viewable(log).log;
            before += log.length;
            after += filtered.length;
            const diff = differences(readerView(log), readerView(filtered));
            if (diff.length === 0) same += 1;
            for (const kind of diff) {
                kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
                if (!examples.has(kind)) examples.set(kind, file);
            }
        }
        console.log(
            `${same} of ${files.length} logs play the same; ${(before / 1e6).toFixed(0)} MB → ${(after / 1e6).toFixed(0)} MB\n` +
                [...kinds].map(([kind, count]) => `  ${kind}: ${count} logs, e.g. ${examples.get(kind)}`).join('\n'),
        );
        expect(kinds).toEqual(new Map());
    });
});
