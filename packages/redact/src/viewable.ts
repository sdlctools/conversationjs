/*
  What a reader of a session needs from its log, and nothing else
  (docs/design/redaction.md, "--viewable-only").

  One table: for each record type that @conversationjs/core's parser,
  tool presenters or stats read, the fields they read. A record of another
  type is dropped whole; a kept record loses every other field. Content
  blocks keep their place (the parser names an event after its block's
  index): a block is trimmed, never removed.

  This package depends on no other, so the table is written out here. A test
  compares what core makes of a log before and after (test/viewable.test.ts):
  a field the player starts to read and this table drops fails it.
*/

type Json = Record<string, unknown>;

/** On every kept record: where it belongs (session, sub-agent) and when. */
const COMMON = ['type', 'uuid', 'timestamp', 'sessionId', 'session_id', 'cwd', 'gitBranch', 'version', 'isSidechain', 'agentId', 'parent_tool_use_id'];

/** The record types kept, and their fields besides `COMMON`. */
export const VIEWABLE_RECORDS: Readonly<Record<string, readonly string[]>> = {
    user: ['isMeta', 'isCompactSummary', 'message', 'toolUseResult'],
    assistant: ['isApiErrorMessage', 'message'],
    // turn_duration, compact_boundary, local_command, and `claude -p`'s init. Other subtypes stay as bare records:
    // a record's timestamp moves a turn's end.
    system: ['subtype', 'durationMs', 'content', 'compactMetadata', 'model', 'claude_code_version'],
    'custom-title': ['customTitle'],
    'ai-title': ['aiTitle'],
    summary: ['summary'],
    'cost-state': ['totalCostUSD', 'totalDuration', 'totalAPIDuration', 'totalLinesAdded', 'totalLinesRemoved', 'modelUsage'],
    result: ['subtype', 'total_cost_usd', 'duration_ms', 'duration_api_ms', 'num_turns', 'modelUsage'],
    rate_limit_event: ['rate_limit_info'],
};

const MESSAGE = ['id', 'role', 'model', 'content', 'stop_reason', 'usage'];

/** A content block's fields, by its type; a block of another type keeps only its type. */
const BLOCKS: Readonly<Record<string, readonly string[]>> = {
    text: ['type', 'text'],
    thinking: ['type', 'thinking'],
    tool_use: ['type', 'id', 'name', 'input'],
    tool_result: ['type', 'tool_use_id', 'content', 'is_error'],
};

/** What the built-in tool presenters read of a tool's structured result. */
const TOOL_RESULT = [
    // Edit, Write: the diff.
    'type',
    'structuredPatch',
    // Bash.
    'stdout',
    'stderr',
    'interrupted',
    'backgroundTaskId',
    // Read: `file`, trimmed below.
    'file',
    // Grep, Glob.
    'mode',
    'numLines',
    'numFiles',
    // WebFetch, WebSearch.
    'bytes',
    'code',
    'codeText',
    'searchCount',
    'durationSeconds',
    // Agent: its figures, and the sub-agent it started.
    'status',
    'isAsync',
    'totalToolUseCount',
    'totalTokens',
    'totalDurationMs',
    'agentId',
    // AskUserQuestion.
    'answers',
];
/** Of the file a Read returned: its size, not its text. */
const READ_FILE = ['numLines', 'originalSize'];

const isObject = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value);

const pick = (source: Json, keys: readonly string[]): Json => {
    const out: Json = {};
    for (const key of keys) if (source[key] !== undefined) out[key] = source[key];
    return out;
};

const block = (value: unknown): unknown => {
    if (!isObject(value)) return value;
    const type = typeof value.type === 'string' ? value.type : undefined;
    const out = pick(value, (type === undefined ? undefined : BLOCKS[type]) ?? ['type']);
    if (type === 'tool_result' && Array.isArray(out.content)) out.content = out.content.map(block);
    return out;
};

const message = (value: unknown): unknown => {
    if (!isObject(value)) return value;
    const out = pick(value, MESSAGE);
    if (Array.isArray(out.content)) out.content = out.content.map(block);
    return out;
};

const toolResult = (value: unknown): unknown => {
    if (!isObject(value)) return undefined;
    const out = pick(value, TOOL_RESULT);
    if (isObject(out.file)) out.file = pick(out.file, READ_FILE);
    return out;
};

/** A record as a reader needs it, or `undefined` when no reader needs it. */
export const viewableRecord = (record: Json): Json | undefined => {
    const type = typeof record.type === 'string' ? record.type : undefined;
    const fields = type === undefined ? undefined : VIEWABLE_RECORDS[type];
    if (!fields) return undefined;
    const out = pick(record, [...COMMON, ...fields]);
    if (out.message !== undefined) out.message = message(out.message);
    if (out.toolUseResult !== undefined) {
        const detail = toolResult(out.toolUseResult);
        if (detail === undefined) delete out.toolUseResult;
        else out.toolUseResult = detail;
    }
    // Only a local command's output is shown; other system records' text isn't.
    if (type === 'system' && record.subtype !== 'local_command') delete out.content;
    return out;
};

/**
 * What stands for dropped records whose time the session's span needs (its first and last moments): a system record
 * with nothing but a time, which the parser and the stats read as time passing.
 */
export const timeStub = (timestamp: string): Json => ({ type: 'system', timestamp, subtype: 'redacted' });

/** Empties the record's thinking blocks (text, signature, redacted data); returns how many it emptied. */
export const dropThinking = (record: Json): number => {
    const content = isObject(record.message) ? record.message.content : undefined;
    if (!Array.isArray(content)) return 0;
    let emptied = 0;
    content.forEach((item, index) => {
        if (!isObject(item)) return;
        if (item.type === 'thinking' && (item.thinking !== '' || item.signature !== undefined)) {
            content[index] = { type: 'thinking', thinking: '' };
            emptied += 1;
        } else if (item.type === 'redacted_thinking' && item.data !== undefined) {
            content[index] = { type: 'redacted_thinking' };
            emptied += 1;
        }
    });
    return emptied;
};
