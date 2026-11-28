import type { RawContentBlock, RawRecord } from './types';

/*
  A session written by hand — for a landing page that has no real log to
  show, for tests, for fixtures. `scriptToRecords` turns it into the same
  records Claude Code writes, so it plays exactly like a real log.

    scriptToJsonl({
      cwd: '/work/stepline',
      turns: [{
        prompt: 'Add retries to the image import job, with a test',
        steps: [
          { say: "I'll read the job first." },
          { tool: 'Read', input: { file_path: '/work/stepline/src/jobs/importImages.ts' }, result: '…', lines: 48 },
          { tool: 'Edit', input: { file_path: '…', old_string: 'a', new_string: 'b' }, line: 12 },
        ],
      }],
    })
*/

export type ScriptStep =
    /** The assistant says something (Markdown). */
    | { say: string; after?: number }
    /** The assistant thinks (shown only with `showThinking`). */
    | { think: string; after?: number }
    /** A tool call and its result. */
    | {
          tool: string;
          input: Record<string, unknown>;
          /** The result's text. */
          result?: string;
          error?: boolean;
          /** Claude Code's structured result (`toolUseResult`); filled in for Edit, Write, Read and Bash when left out. */
          detail?: unknown;
          /** Edit: the line the change starts at (for the diff's line numbers). */
          line?: number;
          /** Read: how many lines were read. */
          lines?: number;
          /** Seconds before the call, and how long it ran. */
          after?: number;
          took?: number;
      };

export interface ScriptTurn {
    prompt: string;
    steps: readonly ScriptStep[];
    /** Seconds between the previous turn's end and this prompt. */
    after?: number;
    /** Output tokens to report for the turn's messages (spread over them). */
    tokens?: number;
}

export interface SessionScript {
    turns: readonly ScriptTurn[];
    cwd?: string;
    sessionId?: string;
    model?: string;
    gitBranch?: string;
    title?: string;
    /** When it starts (default 2026-01-01T09:00:00Z). */
    start?: string | number | Date;
    /** The tokens of the system prompt and tools the first request sends (default 24,000): where the context starts. */
    contextStart?: number;
}

/** A rough token count for text (~3.5 characters a token). */
const tokensIn = (text: string): number => Math.ceil(text.length / 3.5);

const lines = (text: string) => text.split('\n').filter((line, index, all) => line !== '' || index < all.length - 1);

/** A patch replacing `oldString` with `newString` at `line`; lines both share at the start and end stay as context. */
const patchOf = (oldString: string, newString: string, line: number) => {
    const removed = lines(oldString);
    const added = lines(newString);
    let head = 0;
    while (head < removed.length && head < added.length && removed[head] === added[head]) head += 1;
    let tail = 0;
    while (tail < removed.length - head && tail < added.length - head && removed[removed.length - 1 - tail] === added[added.length - 1 - tail]) tail += 1;
    const body = [
        ...removed.slice(0, head).map((l) => ` ${l}`),
        ...removed.slice(head, removed.length - tail).map((l) => `-${l}`),
        ...added.slice(head, added.length - tail).map((l) => `+${l}`),
        ...removed.slice(removed.length - tail).map((l) => ` ${l}`),
    ];
    return [{ oldStart: line, oldLines: removed.length, newStart: line, newLines: added.length, lines: body }];
};

const autoDetail = (step: Extract<ScriptStep, { tool: string }>): unknown => {
    if (step.detail !== undefined) return step.detail;
    const input = step.input;
    const text = step.result ?? '';
    switch (step.tool) {
        case 'Edit':
            return {
                filePath: input.file_path,
                oldString: input.old_string,
                newString: input.new_string,
                structuredPatch: patchOf(String(input.old_string ?? ''), String(input.new_string ?? ''), step.line ?? 1),
            };
        case 'Write':
            return { type: 'create', filePath: input.file_path, content: input.content, structuredPatch: [] };
        case 'Read':
            return { type: 'text', file: { filePath: input.file_path, numLines: step.lines ?? lines(text).length } };
        case 'Bash':
            return step.error ? undefined : { stdout: text, stderr: '', interrupted: false };
        default:
            return undefined;
    }
};

/** The records Claude Code would have logged for this session. */
export const scriptToRecords = (script: SessionScript): RawRecord[] => {
    const start = script.start === undefined ? Date.parse('2026-01-01T09:00:00Z') : new Date(script.start).getTime();
    const sessionId = script.sessionId ?? '00000000-0000-4000-8000-000000000000';
    const base = {
        sessionId,
        cwd: script.cwd ?? '/work/project',
        version: '2.0.0',
        gitBranch: script.gitBranch ?? 'main',
        userType: 'external',
        isSidechain: false,
    };
    const records: RawRecord[] = [];
    let clock = start;
    let n = 0;
    let parent: string | null = null;
    const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
    const add = (record: Partial<RawRecord> & { type: string }) => {
        const id = uuid();
        records.push({ parentUuid: parent, ...base, ...record, uuid: id, timestamp: new Date(clock).toISOString() });
        parent = id;
        return id;
    };

    // Usage as the API reports it: each request reads what is cached and writes (1-hour TTL) what is new since the last one.
    let cached = 0;
    let fresh = script.contextStart ?? 24_000;
    const usageFor = (output: number) => {
        const usage = {
            input_tokens: 3,
            cache_read_input_tokens: cached,
            cache_creation_input_tokens: fresh,
            cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: fresh },
            output_tokens: output,
            service_tier: 'standard',
            speed: 'standard',
            inference_geo: 'global',
        };
        cached += fresh + 3;
        fresh = output;
        return usage;
    };

    if (script.title) records.push({ type: 'ai-title', aiTitle: script.title, sessionId });
    script.turns.forEach((turn, turnIndex) => {
        clock += (turn.after ?? (turnIndex === 0 ? 0 : 20)) * 1000;
        const turnStart = clock;
        add({ type: 'user', message: { role: 'user', content: turn.prompt } });
        fresh += tokensIn(turn.prompt);
        const perMessage = turn.tokens ? Math.round(turn.tokens / Math.max(1, turn.steps.length)) : undefined;
        turn.steps.forEach((step, stepIndex) => {
            clock += (step.after ?? 2) * 1000;
            const messageId = `msg_${turnIndex}_${stepIndex}`;
            const last = stepIndex === turn.steps.length - 1;
            const message = (content: RawContentBlock[], stop: string) => ({
                id: messageId,
                role: 'assistant',
                model: script.model ?? 'claude-sonnet-5-5',
                content,
                stop_reason: stop,
                usage: usageFor(perMessage ?? tokensIn(JSON.stringify(content)) + 40),
            });
            if ('say' in step) {
                add({ type: 'assistant', message: message([{ type: 'text', text: step.say }], last ? 'end_turn' : 'tool_use') });
            } else if ('think' in step) {
                add({ type: 'assistant', message: message([{ type: 'thinking', thinking: step.think }], last ? 'end_turn' : 'tool_use') });
            } else {
                const toolUseId = `toolu_${turnIndex}_${stepIndex}`;
                add({ type: 'assistant', message: message([{ type: 'tool_use', id: toolUseId, name: step.tool, input: step.input }], 'tool_use') });
                clock += (step.took ?? 1) * 1000;
                const detail = autoDetail(step);
                add({
                    type: 'user',
                    message: {
                        role: 'user',
                        content: [{ type: 'tool_result', tool_use_id: toolUseId, content: step.result ?? '', is_error: step.error === true }],
                    },
                    ...(detail !== undefined ? { toolUseResult: detail } : step.error ? { toolUseResult: `Error: ${step.result ?? ''}` } : {}),
                });
                // The result joins the next request's prompt (a Read's file, at ~12 tokens a line).
                fresh += tokensIn(step.result ?? '') + (step.lines ?? 0) * 12;
            }
        });
        clock += 500;
        add({ type: 'system', subtype: 'turn_duration', durationMs: clock - turnStart });
    });
    return records;
};

/** The session as the JSONL text Claude Code would have written. */
export const scriptToJsonl = (script: SessionScript): string =>
    scriptToRecords(script)
        .map((record) => JSON.stringify(record))
        .join('\n') + '\n';
