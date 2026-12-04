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
    /** A sub-agent (an `Agent` call): its own steps go to its own log (`scriptToLogs`). */
    | { agent: string; type?: string; prompt?: string; steps: readonly ScriptStep[]; result?: string; after?: number }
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

/** A sub-agent's log, as Claude Code writes it beside the session's: `<session>/subagents/agent-<id>.jsonl`. */
export interface ScriptAgentLog {
    id: string;
    /** The `Agent` call that started it (its `.meta.json`'s `toolUseId`). */
    toolUseId: string;
    description: string;
    agentType: string;
    records: RawRecord[];
}

/** The records Claude Code would have logged for this session: the session's own, and each sub-agent's. */
export const scriptToLogs = (script: SessionScript): { main: RawRecord[]; agents: ScriptAgentLog[] } => {
    const start = script.start === undefined ? Date.parse('2026-01-01T09:00:00Z') : new Date(script.start).getTime();
    const sessionId = script.sessionId ?? '00000000-0000-4000-8000-000000000000';
    const model = script.model ?? 'claude-sonnet-5-5';
    const base = {
        sessionId,
        cwd: script.cwd ?? '/work/project',
        version: '2.0.0',
        gitBranch: script.gitBranch ?? 'main',
        userType: 'external',
        isSidechain: false,
    };
    let clock = start;
    let n = 0;
    const uuid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

    /** One log: its records, chained by parentUuid, and its prompt cache (each request reads what is cached and writes what is new, 1-hour TTL). */
    const writer = (fields: Partial<RawRecord>, contextStart: number) => {
        const records: RawRecord[] = [];
        let parent: string | null = null;
        let cached = 0;
        let fresh = contextStart;
        return {
            records,
            add(record: Partial<RawRecord> & { type: string }) {
                const id = uuid();
                records.push({ parentUuid: parent, ...base, ...fields, ...record, uuid: id, timestamp: new Date(clock).toISOString() });
                parent = id;
            },
            usage(output: number) {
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
            },
            /** What joins the next request's prompt (a prompt, a tool result). */
            grow(tokens: number) {
                fresh += tokens;
            },
        };
    };
    type Writer = ReturnType<typeof writer>;
    const main = writer({}, script.contextStart ?? 24_000);
    const agents: ScriptAgentLog[] = [];

    /** A turn's steps into a log; an `agent` step writes its own log too. Returns the output tokens written. */
    const steps = (log: Writer, list: readonly ScriptStep[], key: string, perMessage?: number): number => {
        let output = 0;
        list.forEach((step, stepIndex) => {
            clock += (step.after ?? 2) * 1000;
            const messageId = `msg_${key}_${stepIndex}`;
            const last = stepIndex === list.length - 1;
            const message = (content: RawContentBlock[], stop: string) => {
                const tokens = perMessage ?? tokensIn(JSON.stringify(content)) + 40;
                output += tokens;
                return { id: messageId, role: 'assistant', model, content, stop_reason: stop, usage: log.usage(tokens) };
            };
            if ('say' in step) {
                log.add({ type: 'assistant', message: message([{ type: 'text', text: step.say }], last ? 'end_turn' : 'tool_use') });
            } else if ('think' in step) {
                log.add({ type: 'assistant', message: message([{ type: 'thinking', thinking: step.think }], last ? 'end_turn' : 'tool_use') });
            } else if ('agent' in step) {
                const toolUseId = `toolu_${key}_${stepIndex}`;
                const agentId = `a${key.replace(/\W/g, '')}x${stepIndex}`;
                const agentType = step.type ?? 'general-purpose';
                const prompt = step.prompt ?? step.agent;
                log.add({
                    type: 'assistant',
                    message: message(
                        [{ type: 'tool_use', id: toolUseId, name: 'Agent', input: { description: step.agent, subagent_type: agentType, prompt } }],
                        'tool_use',
                    ),
                });
                const began = clock;
                const sub = writer({ isSidechain: true, agentId }, 12_000);
                sub.add({ type: 'user', message: { role: 'user', content: prompt } });
                sub.grow(tokensIn(prompt));
                const tokens = steps(sub, step.steps, `${key}_${stepIndex}`);
                agents.push({ id: agentId, toolUseId, description: step.agent, agentType, records: sub.records });
                clock += 1000;
                const report = step.result ?? 'Done.';
                log.add({
                    type: 'user',
                    message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: toolUseId, content: [{ type: 'text', text: report }] }] },
                    toolUseResult: {
                        status: 'completed',
                        agentId,
                        agentType,
                        totalToolUseCount: step.steps.filter((s) => 'tool' in s).length,
                        totalTokens: tokens,
                        totalDurationMs: clock - began,
                    },
                });
                log.grow(tokensIn(report));
            } else {
                const toolUseId = `toolu_${key}_${stepIndex}`;
                log.add({ type: 'assistant', message: message([{ type: 'tool_use', id: toolUseId, name: step.tool, input: step.input }], 'tool_use') });
                clock += (step.took ?? 1) * 1000;
                const detail = autoDetail(step);
                log.add({
                    type: 'user',
                    message: {
                        role: 'user',
                        content: [{ type: 'tool_result', tool_use_id: toolUseId, content: step.result ?? '', is_error: step.error === true }],
                    },
                    ...(detail !== undefined ? { toolUseResult: detail } : step.error ? { toolUseResult: `Error: ${step.result ?? ''}` } : {}),
                });
                // The result joins the next request's prompt (a Read's file, at ~12 tokens a line).
                log.grow(tokensIn(step.result ?? '') + (step.lines ?? 0) * 12);
            }
        });
        return output;
    };

    if (script.title) main.records.push({ type: 'ai-title', aiTitle: script.title, sessionId });
    script.turns.forEach((turn, turnIndex) => {
        clock += (turn.after ?? (turnIndex === 0 ? 0 : 20)) * 1000;
        const turnStart = clock;
        main.add({ type: 'user', message: { role: 'user', content: turn.prompt } });
        main.grow(tokensIn(turn.prompt));
        steps(main, turn.steps, String(turnIndex), turn.tokens ? Math.round(turn.tokens / Math.max(1, turn.steps.length)) : undefined);
        clock += 500;
        main.add({ type: 'system', subtype: 'turn_duration', durationMs: clock - turnStart });
    });
    return { main: main.records, agents };
};

/** The records Claude Code would have logged in the session's own log (sub-agents' logs: `scriptToLogs`). */
export const scriptToRecords = (script: SessionScript): RawRecord[] => scriptToLogs(script).main;

/** The session as the JSONL text Claude Code would have written. */
export const scriptToJsonl = (script: SessionScript): string =>
    scriptToRecords(script)
        .map((record) => JSON.stringify(record))
        .join('\n') + '\n';
