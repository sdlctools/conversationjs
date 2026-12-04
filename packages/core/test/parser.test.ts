import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cleanPromptText, parseTranscript, TranscriptParser } from '../src/parser';
import type { RawRecord } from '../src/types';

const SAMPLE = readFileSync(new URL('../../../fixtures/sample-session.jsonl', import.meta.url), 'utf8');

let n = 0;
const rec = (record: Partial<RawRecord> & { type: string }): RawRecord => ({
    uuid: `u-${++n}`,
    timestamp: new Date(Date.UTC(2026, 0, 1, 9, 0, n)).toISOString(),
    sessionId: 's',
    cwd: '/w',
    ...record,
});
const prompt = (text: string) => rec({ type: 'user', message: { role: 'user', content: text } });
const say = (text: string, stop = 'tool_use', id = `m-${n}`) =>
    rec({ type: 'assistant', message: { id, role: 'assistant', content: [{ type: 'text', text }], stop_reason: stop } });
const toolUse = (id: string, name = 'Bash', input: Record<string, unknown> = { command: 'ls' }) =>
    rec({ type: 'assistant', message: { id: `m-${id}`, role: 'assistant', content: [{ type: 'tool_use', id, name, input }], stop_reason: 'tool_use' } });
const toolResult = (id: string, content = 'ok', detail?: unknown) =>
    rec({
        type: 'user',
        message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: id, content }] },
        ...(detail ? { toolUseResult: detail } : {}),
    });
const types = (parser: { events: readonly { type: string }[] }) => parser.events.map((event) => event.type);

describe('reading a session log', () => {
    it('reads the same events however the text is chunked', () => {
        const whole = parseTranscript(SAMPLE).events;
        const parser = new TranscriptParser();
        for (let index = 0; index < SAMPLE.length; index += 37) parser.write(SAMPLE.slice(index, index + 37));
        parser.end();
        expect(parser.events).toEqual(whole);
        expect(types(parser)).toEqual([
            'prompt',
            'text',
            'tool',
            'tool',
            'tool',
            'tool',
            'tool',
            'text',
            'turn-end',
            'prompt',
            'tool',
            'tool',
            'tool',
            'tool',
            'tool',
            'text',
            'turn-end',
        ]);
        expect(parser.badLines).toBe(0);
    });

    it('waits for the rest of a line cut mid-write', () => {
        const parser = new TranscriptParser();
        const line = JSON.stringify(prompt('hello'));
        expect(parser.write(line.slice(0, 20)).added).toHaveLength(0);
        expect(parser.write(`${line.slice(20)}\n`).added.map((event) => event.type)).toEqual(['prompt']);
    });

    it('attaches a tool result that arrives later, reporting the tool as updated', () => {
        const parser = new TranscriptParser();
        parser.addRecords([prompt('go'), toolUse('t1')]);
        const tool = parser.events[1]!;
        expect(tool).toMatchObject({ type: 'tool', name: 'Bash' });
        expect(tool.type === 'tool' && tool.result).toBeUndefined();
        const change = parser.addRecords([toolResult('t1', 'done', { stdout: 'done', stderr: '' })]);
        expect(change.added).toHaveLength(0);
        expect(change.updated).toEqual([tool]);
        expect(tool).toMatchObject({ result: { text: 'done', isError: false, detail: { stdout: 'done' } } });
    });

    it('drops harness noise: meta records, reminders, sidechains, duplicates', () => {
        const parser = new TranscriptParser();
        const first = prompt('real');
        parser.addRecords([
            rec({ type: 'user', isMeta: true, message: { role: 'user', content: 'Caveat: …' } }),
            rec({ type: 'user', message: { role: 'user', content: '<system-reminder>be nice</system-reminder>' } }),
            rec({ type: 'user', message: { role: 'user', content: '<task-notification>done</task-notification>' } }),
            rec({ type: 'assistant', isSidechain: true, message: { role: 'assistant', content: [{ type: 'text', text: 'sub-agent' }] } }),
            rec({ type: 'attachment' }),
            first,
            first,
        ]);
        expect(types(parser)).toEqual(['prompt']);
    });

    it('collapses pasted blocks and removes reminders from a prompt', () => {
        expect(cleanPromptText('  \n<pasted_content id="1">\na\nb\n</pasted_content id="1">\n\n\n\nnow this<system-reminder>x</system-reminder>  ')).toBe(
            '[Pasted text #1 +2 lines]\n\nnow this',
        );
    });

    it('reads slash commands with their output, and interruptions', () => {
        const parser = new TranscriptParser();
        parser.addRecords([
            prompt('<command-name>/model</command-name>\n<command-message>model</command-message>\n<command-args>opus</command-args>'),
            prompt('<local-command-stdout>Set model to opus</local-command-stdout>'),
            prompt('fix it'),
            toolUse('t9'),
            rec({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: '[Request interrupted by user for tool use]' }] } }),
        ]);
        expect(parser.events.map((event) => event.type)).toEqual(['command', 'prompt', 'tool', 'interrupt']);
        expect(parser.events[0]).toMatchObject({ name: '/model', args: 'opus', output: 'Set model to opus' });
    });

    it('ends a turn at turn_duration, at the next prompt, or at the end of the log', () => {
        const withDuration = new TranscriptParser();
        withDuration.addRecords([prompt('a'), say('b', 'end_turn', 'm1'), rec({ type: 'system', subtype: 'turn_duration', durationMs: 4200 })]);
        expect(types(withDuration)).toEqual(['prompt', 'text', 'turn-end']);
        expect(withDuration.events[2]).toMatchObject({ durationMs: 4200 });
        // It ends when its last message was written, whether turn_duration or another record comes next.
        const message = withDuration.events[1]!;
        expect(withDuration.events[2]!.ts).toBe(message.ts);
        const withNoise = new TranscriptParser();
        withNoise.addRecords([
            prompt('a'),
            say('b', 'end_turn', 'm1'),
            { type: 'mode' } as RawRecord,
            rec({ type: 'system', subtype: 'turn_duration', durationMs: 4200 }),
        ]);
        expect(withNoise.events[2]).toMatchObject({ type: 'turn-end', ts: withNoise.events[1]!.ts, durationMs: 4200 });

        const nextPrompt = new TranscriptParser();
        nextPrompt.addRecords([prompt('a'), say('b', 'tool_use'), prompt('c')]);
        expect(types(nextPrompt)).toEqual(['prompt', 'text', 'turn-end', 'prompt']);

        const atEnd = new TranscriptParser();
        atEnd.addRecords([prompt('a'), say('b', 'tool_use')]);
        expect(types(atEnd)).toEqual(['prompt', 'text']);
        atEnd.end();
        expect(types(atEnd)).toEqual(['prompt', 'text', 'turn-end']);
    });

    it('ends a headless run’s turn at the records Claude Code writes after its last message (no turn_duration)', () => {
        const parser = new TranscriptParser();
        parser.addRecords([
            prompt('a'),
            say('b', 'end_turn', 'm1'),
            { type: 'last-prompt' } as RawRecord,
            { type: 'cost-state', totalCostUSD: 1 } as RawRecord,
        ]);
        expect(types(parser)).toEqual(['prompt', 'text', 'turn-end']);
    });

    it('ends a turn after an end_turn message once something else is logged, keeping a later duration', () => {
        const parser = new TranscriptParser();
        parser.addRecords([prompt('a'), say('b', 'end_turn', 'm1')]);
        expect(types(parser)).toEqual(['prompt', 'text']);
        parser.addRecords([rec({ type: 'system', subtype: 'away_summary', content: 'x' })]);
        expect(types(parser)).toEqual(['prompt', 'text', 'turn-end']);
        const change = parser.addRecords([rec({ type: 'system', subtype: 'turn_duration', durationMs: 9000 })]);
        expect(change.updated).toEqual([parser.events[2]]);
        expect(parser.events[2]).toMatchObject({ durationMs: 9000 });
    });

    it('collects what the log says about the session', () => {
        const { meta } = parseTranscript(SAMPLE);
        expect(meta).toMatchObject({
            cwd: '/work/stepline',
            title: 'Retries for the image import job',
            model: 'claude-sonnet-5-5',
            gitBranch: 'feature/import-retries',
        });
    });

    it('turns an API error into an error event, and counts each message’s tokens once', () => {
        const parser = new TranscriptParser();
        parser.addRecords([
            prompt('a'),
            rec({
                type: 'assistant',
                message: { id: 'm1', role: 'assistant', content: [{ type: 'thinking', thinking: 'hmm' }], usage: { output_tokens: 300 } },
            }),
            rec({ type: 'assistant', message: { id: 'm1', role: 'assistant', content: [{ type: 'text', text: 'hi' }], usage: { output_tokens: 300 } } }),
            rec({ type: 'assistant', isApiErrorMessage: true, message: { role: 'assistant', content: [{ type: 'text', text: 'API Error: overloaded' }] } }),
        ]);
        expect(parser.events.map((event) => [event.type, 'outputTokens' in event ? event.outputTokens : undefined])).toEqual([
            ['prompt', undefined],
            ['thinking', 300],
            ['text', undefined],
            ['error', undefined],
        ]);
    });
});
