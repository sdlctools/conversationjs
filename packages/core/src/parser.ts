import type { AgentRef, RawContentBlock, RawRecord, SessionMeta, SubagentActivity, ToolEvent, ToolResult, TranscriptEvent } from './types';

/*
  Reads a Claude Code session log, a chunk at a time, into events.

  A log is JSONL: one record per line, appended while the session runs. The
  parser takes text in arbitrary chunks (a line may be split across two),
  so it can follow a file that is still being written. Records are
  normalised as they arrive:

  - An assistant message is logged one content block per line (all sharing
    `message.id`); each block becomes its own event.
  - A tool's result arrives later, on a `user` record carrying a
    `tool_result`; it is attached to the tool's event, which is *updated*
    rather than added — a player waits on it.
  - Harness noise (meta records, system reminders, sidechains, hook output)
    is dropped; slash commands, interruptions, compaction and API errors
    become events of their own.
  - A turn ends at `system/turn_duration`, or — for logs that lack it — when
    the next prompt arrives or the log ends.
*/

export interface ParserChange {
    /** Events added since the last change, in order. */
    added: readonly TranscriptEvent[];
    /** Events already seen that changed (a tool's result arrived, a turn's duration became known). */
    updated: readonly TranscriptEvent[];
}

const INTERRUPT_RE = /^\[Request interrupted by user/;
/** Wrappers whose whole message is harness talk, not the user's words. */
const NOISE_RE =
    /^<(system-reminder|task-notification|local-command-caveat|user-prompt-submit-hook|command-message|local-command-stdout|local-command-stderr|bash-stdout|bash-stderr|tool-use-error|post-tool-use-hook)\b/;

const tag = (text: string, name: string): string | undefined => {
    const match = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(text);
    return match ? match[1] : undefined;
};

/** The user's words as Claude Code shows them: pasted blocks collapsed, reminders removed. */
export const cleanPromptText = (raw: string): string => {
    let pasted = 0;
    return raw
        .replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, '')
        .replace(/<pasted_content\b[^>]*>([\s\S]*?)<\/pasted_content\b[^>]*>/g, (_all, body: string) => {
            pasted += 1;
            const lines = body.trim().split('\n').length;
            return `[Pasted text #${pasted} +${lines} lines]`;
        })
        .replace(/[ \t]+$/gm, '')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
};

const blockText = (content: string | readonly RawContentBlock[] | undefined): { text: string; images: number } => {
    if (content === undefined) return { text: '', images: 0 };
    if (typeof content === 'string') return { text: content, images: 0 };
    let images = 0;
    const texts: string[] = [];
    for (const block of content) {
        if (block.type === 'text' && typeof block.text === 'string') texts.push(block.text);
        else if (block.type === 'image') images += 1;
    }
    return { text: texts.join('\n'), images };
};

export interface ParserOptions {
    /**
     * Called with every record read (once per uuid), sub-agents' included,
     * right after it was read, with the events it added and updated — so a
     * consumer sees records and events interleaved in order (stats do).
     */
    onRecord?: (record: RawRecord, effects: { added: readonly TranscriptEvent[]; updated: readonly TranscriptEvent[] }) => void;
}

/** A sub-agent's record: `isSidechain` in a session log, `parent_tool_use_id` in `claude -p` stream-json. */
export const isSubagentRecord = (record: RawRecord): boolean =>
    record.isSidechain === true || (typeof record.parent_tool_use_id === 'string' && record.parent_tool_use_id !== '');

/** What a `user` record is, as the parser reads it. */
export type UserRecordKind =
    /** Meta records, compaction summaries, harness noise (reminders, hook output), empty messages. */
    | { kind: 'ignored' }
    | { kind: 'tool-results'; results: readonly Extract<RawContentBlock, { type: 'tool_result' }>[] }
    | { kind: 'interrupt' }
    /** A slash command (`/model opus`) or shell-mode input (`! ls`, as name "!"). */
    | { kind: 'command'; name: string; args: string }
    /** A slash command's or shell input's output. */
    | { kind: 'output'; text: string }
    /** What the user typed: a turn starts here. */
    | { kind: 'prompt'; text: string; images: number };

/**
 * **What a `user` record is**: the one place that tells a prompt (a turn's
 * start) from tool results, commands, interruptions and harness noise.
 * The parser uses it, and so does anything that indexes turns in a log
 * without parsing all of it (the server's turn index).
 */
export const classifyUserRecord = (record: RawRecord): UserRecordKind => {
    if (record.type !== 'user' || record.isMeta || record.isCompactSummary) return { kind: 'ignored' };
    const content = record.message?.content;
    if (Array.isArray(content) && content.some((block) => block.type === 'tool_result')) {
        return {
            kind: 'tool-results',
            results: content.filter((block): block is Extract<RawContentBlock, { type: 'tool_result' }> => block.type === 'tool_result'),
        };
    }
    const { text: rawText, images } = blockText(content as string | readonly RawContentBlock[] | undefined);
    const text = rawText.trim();
    if (INTERRUPT_RE.test(text)) return { kind: 'interrupt' };
    const commandName = tag(text, 'command-name');
    if (commandName !== undefined) return { kind: 'command', name: commandName.trim(), args: (tag(text, 'command-args') ?? '').trim() };
    const bashInput = tag(text, 'bash-input');
    if (bashInput !== undefined) return { kind: 'command', name: '!', args: bashInput.trim() };
    const output = tag(text, 'local-command-stdout') ?? tag(text, 'bash-stdout');
    if (output !== undefined) return { kind: 'output', text: output };
    if (NOISE_RE.test(text)) return { kind: 'ignored' };
    const cleaned = cleanPromptText(text);
    if (!cleaned && images === 0) return { kind: 'ignored' };
    return { kind: 'prompt', text: cleaned, images };
};

export class TranscriptParser {
    readonly events: TranscriptEvent[] = [];
    readonly meta: SessionMeta = {};
    /** Lines that were not valid JSON (a log cut mid-write is normal; this counts the rest). */
    badLines = 0;

    private buffer = '';
    private seen = new Set<string>();
    private tools = new Map<string, ToolEvent>();
    private messageTokens = new Map<string, number>();
    private lastTs = 0;
    /** The current turn has assistant activity and has not ended. */
    private turnOpen = false;
    /** An assistant message ended its turn (`end_turn`): the turn ends at the next record from elsewhere. */
    private pendingEnd: string | undefined;
    private added: TranscriptEvent[] = [];
    private updated = new Set<TranscriptEvent>();
    /** Events updated, in order, since the last drain (for `onRecord`). */
    private touchedLog: TranscriptEvent[] = [];

    constructor(private readonly options: ParserOptions = {}) {}

    /** Feed raw text; complete lines are parsed, a trailing partial line waits for the rest. */
    write(chunk: string, options: { agent?: AgentRef } = {}): ParserChange {
        // Each log has its own partial line: a sub-agent's chunks interleave with the main log's.
        const key = options.agent?.id ?? '';
        if (options.agent?.toolUseId) this.linkAgent(options.agent.id, options.agent.toolUseId);
        let buffer = (key ? this.agentBuffers.get(key) : this.buffer) ?? '';
        buffer += chunk;
        let newline = buffer.indexOf('\n');
        while (newline !== -1) {
            const line = buffer.slice(0, newline);
            buffer = buffer.slice(newline + 1);
            this.line(line);
            newline = buffer.indexOf('\n');
        }
        if (key) this.agentBuffers.set(key, buffer);
        else this.buffer = buffer;
        return this.drain();
    }

    /** A sub-agent's activity, by its id (filled as its log is read, whether or not its call is known yet). */
    readonly subagents = new Map<string, SubagentActivity>();
    private readonly agentBuffers = new Map<string, string>();
    /** Sub-agent id → the call that started it. */
    private readonly agentCalls = new Map<string, string>();
    private readonly agentMessages = new Set<string>();

    /** Ties a sub-agent to its `Agent` call: its activity shows on that call from now on. */
    private linkAgent(agentId: string, toolUseId: string) {
        this.agentCalls.set(agentId, toolUseId);
        const tool = this.tools.get(toolUseId);
        const activity = this.subagents.get(agentId);
        if (tool && activity && tool.subagent !== activity) {
            tool.subagent = activity;
            this.touch(tool);
        }
    }

    /** A record from a sub-agent's log: what it did, onto its activity (and its call, once known). */
    private subagentRecord(record: RawRecord) {
        const agentId = typeof record.agentId === 'string' ? record.agentId : undefined;
        if (!agentId || record.type !== 'assistant') return;
        let activity = this.subagents.get(agentId);
        if (!activity) {
            activity = { id: agentId, tools: [], tokens: 0 };
            this.subagents.set(agentId, activity);
        }
        const ts = record.timestamp ? Date.parse(record.timestamp) : Number.NaN;
        if (Number.isFinite(ts)) {
            activity.startTs ??= ts;
            activity.endTs = ts;
        }
        const message = record.message;
        const id = message?.id;
        if (id && !this.agentMessages.has(id) && typeof message?.usage?.output_tokens === 'number') {
            this.agentMessages.add(id);
            activity.tokens += message.usage.output_tokens;
        }
        const content = Array.isArray(message?.content) ? message.content : [];
        for (const block of content) {
            if (block.type === 'tool_use' && typeof block.name === 'string') {
                activity.tools.push({
                    name: block.name,
                    input: (block.input && typeof block.input === 'object' ? block.input : {}) as Record<string, unknown>,
                });
            }
        }
        const call = this.agentCalls.get(agentId);
        const tool = call ? this.tools.get(call) : undefined;
        if (tool) {
            tool.subagent = activity;
            this.touch(tool);
        }
    }

    /** The log is complete: parse any last line without a newline and close an open turn. */
    end(): ParserChange {
        if (this.buffer.trim()) this.line(this.buffer);
        this.buffer = '';
        this.closeTurn(this.lastTs);
        return this.drain();
    }

    /** Add records already parsed (from an API, a test, a scripted session). */
    addRecords(records: readonly RawRecord[]): ParserChange {
        for (const record of records) this.record(record);
        return this.drain();
    }

    private drain(): ParserChange {
        const change = { added: this.added, updated: [...this.updated].filter((event) => !this.added.includes(event)) };
        this.added = [];
        this.updated = new Set();
        this.touchedLog = [];
        return change;
    }

    private line(line: string) {
        const trimmed = line.trim();
        if (!trimmed) return;
        let record: unknown;
        try {
            record = JSON.parse(trimmed);
        } catch {
            this.badLines += 1;
            return;
        }
        if (record && typeof record === 'object' && !Array.isArray(record)) this.record(record as RawRecord);
    }

    private push(event: TranscriptEvent) {
        this.events.push(event);
        this.added.push(event);
    }

    private touch(event: TranscriptEvent) {
        this.updated.add(event);
        this.touchedLog.push(event);
    }

    private closeTurn(ts: number, durationMs?: number) {
        this.pendingEnd = undefined;
        if (!this.turnOpen) return;
        this.turnOpen = false;
        this.push({ type: 'turn-end', id: `turn-end-${this.events.length}`, ts, durationMs });
    }

    private record(record: RawRecord) {
        if (record.uuid) {
            if (this.seen.has(record.uuid)) return;
            this.seen.add(record.uuid);
        }
        const added = this.added.length;
        const touched = this.touchedLog.length;
        this.normalise(record);
        this.options.onRecord?.(record, { added: this.added.slice(added), updated: this.touchedLog.slice(touched) });
    }

    private normalise(record: RawRecord) {
        this.readMeta(record);
        if (isSubagentRecord(record)) return this.subagentRecord(record);

        const parsedTs = record.timestamp ? Date.parse(record.timestamp) : Number.NaN;
        const ts = Number.isFinite(parsedTs) ? parsedTs : this.lastTs;
        if (ts > this.lastTs) this.lastTs = ts;

        // A message that ended its turn: the turn closes once anything else is logged — any record but another block of
        // the same message (none ever comes between them: checked on 3,900 such messages). Headless runs (`claude -p`)
        // never write turn_duration; their turn ends with the message, then `last-prompt` and `cost-state` records.
        // Either way the turn ends when its last message was written: what comes next (a turn_duration, or a record no
        // reader sees) only closes it, so the end doesn't depend on Claude Code's bookkeeping.
        if (this.pendingEnd !== undefined && !(record.type === 'assistant' && record.message?.id === this.pendingEnd)) {
            const durationMs =
                record.type === 'system' && record.subtype === 'turn_duration' && typeof record.durationMs === 'number' ? record.durationMs : undefined;
            this.closeTurn(this.lastTsBefore(ts), durationMs);
        }

        switch (record.type) {
            case 'assistant':
                this.assistant(record, ts);
                break;
            case 'user':
                this.user(record, ts);
                break;
            case 'system':
                this.system(record, ts);
                break;
        }
    }

    private lastTsBefore(ts: number): number {
        const last = this.events.at(-1);
        return last ? last.ts : ts;
    }

    private readMeta(record: RawRecord) {
        const meta = this.meta;
        if (typeof record.sessionId === 'string') meta.sessionId ??= record.sessionId;
        // `claude -p` stream-json: the session's id, its directory and model on the init record.
        if (typeof record.session_id === 'string') meta.sessionId ??= record.session_id;
        if (record.type === 'system' && record.subtype === 'init') {
            if (typeof record.model === 'string') meta.model = record.model;
            if (typeof record.claude_code_version === 'string') meta.version = record.claude_code_version;
        }
        if (typeof record.cwd === 'string') meta.cwd = record.cwd;
        if (typeof record.gitBranch === 'string') meta.gitBranch = record.gitBranch;
        if (typeof record.version === 'string') meta.version = record.version;
        const model = record.message?.model;
        if (record.type === 'assistant' && !isSubagentRecord(record) && typeof model === 'string' && !model.startsWith('<')) meta.model = model;
        if (record.type === 'custom-title' && typeof record.customTitle === 'string') meta.title = record.customTitle;
        else if (record.type === 'ai-title' && typeof record.aiTitle === 'string' && meta.title === undefined) meta.title = record.aiTitle;
        else if (record.type === 'summary' && typeof record.summary === 'string' && meta.title === undefined) meta.title = record.summary;
    }

    /** A message's token figures, the first time one of its records is read. */
    private tokensFor(record: RawRecord): { outputTokens: number; totalTokens: number } | undefined {
        const id = record.message?.id;
        const usage = record.message?.usage as Record<string, unknown> | undefined;
        const output = usage?.output_tokens;
        if (!id || !usage || typeof output !== 'number' || this.messageTokens.has(id)) return undefined;
        const count = (key: string) => (typeof usage[key] === 'number' ? (usage[key] as number) : 0);
        this.messageTokens.set(id, output);
        return { outputTokens: output, totalTokens: count('input_tokens') + count('cache_read_input_tokens') + count('cache_creation_input_tokens') + output };
    }

    private assistant(record: RawRecord, ts: number) {
        const content = record.message?.content;
        const blocks: readonly RawContentBlock[] = typeof content === 'string' ? [{ type: 'text', text: content }] : (content ?? []);
        const id = record.uuid ?? `a${this.events.length}`;
        let tokens = this.tokensFor(record);
        const take = () => {
            const value = tokens;
            tokens = undefined;
            return value ?? {};
        };
        blocks.forEach((block, index) => {
            const eventId = `${id}:${index}`;
            if (block.type === 'text' && typeof block.text === 'string') {
                const text = block.text.trim();
                if (!text || text === '(no content)') return;
                this.turnOpen = true;
                if (record.isApiErrorMessage) this.push({ type: 'error', id: eventId, ts, text });
                else this.push({ type: 'text', id: eventId, ts, text, ...take() });
            } else if (block.type === 'thinking' && typeof block.thinking === 'string') {
                this.turnOpen = true;
                if (block.thinking.trim()) this.push({ type: 'thinking', id: eventId, ts, text: block.thinking.trim(), ...take() });
            } else if (block.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string') {
                this.turnOpen = true;
                const event: ToolEvent = {
                    type: 'tool',
                    id: eventId,
                    ts,
                    toolUseId: block.id,
                    name: block.name,
                    input: (block.input && typeof block.input === 'object' ? block.input : {}) as Record<string, unknown>,
                    ...take(),
                };
                this.tools.set(block.id, event);
                this.push(event);
            }
        });
        // No event took the figures (an empty thinking block, as redacted thinking is): a later record of the message will.
        if (tokens !== undefined && record.message?.id) this.messageTokens.delete(record.message.id);
        if (record.message?.stop_reason === 'end_turn' && record.message.id) this.pendingEnd = record.message.id;
    }

    private user(record: RawRecord, ts: number) {
        const kind = classifyUserRecord(record);
        const id = record.uuid ?? `u${this.events.length}`;
        switch (kind.kind) {
            case 'tool-results':
                for (const block of kind.results) {
                    const tool = this.tools.get(String(block.tool_use_id));
                    if (!tool) continue;
                    const { text, images } = blockText(block.content as string | readonly RawContentBlock[] | undefined);
                    const result: ToolResult = { text, isError: block.is_error === true, images, ts };
                    if (record.toolUseResult !== undefined) result.detail = record.toolUseResult;
                    tool.result = result;
                    // An Agent call's result names its sub-agent: the link, for logs read without the server's tags.
                    const agentId = (record.toolUseResult as { agentId?: unknown } | undefined)?.agentId;
                    if (typeof agentId === 'string') this.linkAgent(agentId, tool.toolUseId);
                    this.touch(tool);
                }
                return;
            case 'interrupt':
                // The interruption ends the turn itself: no "Churned for…" after it.
                this.push({ type: 'interrupt', id, ts });
                this.turnOpen = false;
                this.pendingEnd = undefined;
                return;
            case 'command':
                this.closeTurn(this.lastTsBefore(ts));
                this.push({ type: 'command', id, ts, name: kind.name, args: kind.args });
                return;
            case 'output':
                this.commandOutput(kind.text);
                return;
            case 'prompt':
                this.closeTurn(this.lastTsBefore(ts));
                this.push({ type: 'prompt', id, ts, text: kind.text, images: kind.images });
                return;
        }
    }

    private commandOutput(output: string) {
        const last = this.events.at(-1);
        const clean = output.replace(/\u001b\[[0-9;]*m/g, '').trim();
        if (last?.type === 'command' && clean) {
            last.output = last.output ? `${last.output}\n${clean}` : clean;
            this.touch(last);
        }
    }

    private system(record: RawRecord, ts: number) {
        switch (record.subtype) {
            case 'turn_duration': {
                const durationMs = typeof record.durationMs === 'number' ? record.durationMs : undefined;
                if (this.turnOpen) {
                    this.closeTurn(ts, durationMs);
                    return;
                }
                // The turn was already closed (by `end_turn`): give it its duration.
                for (let index = this.events.length - 1; index >= 0; index -= 1) {
                    const event = this.events[index]!;
                    if (event.type === 'turn-end') {
                        if (event.durationMs === undefined) {
                            event.durationMs = durationMs;
                            this.touch(event);
                        }
                        return;
                    }
                    if (event.type === 'prompt') return;
                }
                return;
            }
            case 'compact_boundary':
                this.closeTurn(this.lastTsBefore(ts));
                this.push({ type: 'compact', id: record.uuid ?? `c${this.events.length}`, ts });
                return;
            case 'local_command':
                if (typeof record.content === 'string') {
                    const output = tag(record.content, 'local-command-stdout') ?? tag(record.content, 'local-command-stderr');
                    if (output !== undefined) this.commandOutput(output);
                }
                return;
        }
    }
}

/** Parse a whole log at once. */
export const parseTranscript = (jsonl: string): { events: TranscriptEvent[]; meta: SessionMeta } => {
    const parser = new TranscriptParser();
    parser.write(jsonl);
    parser.end();
    return { events: parser.events, meta: parser.meta };
};
