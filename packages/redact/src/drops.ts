/*
  What `drop` takes out of a record (docs/design/redaction.md, "Emails, home folders and the other drops"). Each
  works on a parsed record, in place, and returns how many things it took out. Blocks keep their place (the parser
  names an event after its block's index), and what goes leaves a marker the terminal shows, so a reader sees that
  something was there.
*/

type Json = Record<string, unknown>;

/** What `drop` can take out. */
export type Drop = 'thinking' | 'images' | 'tool-results' | 'tool-inputs';
export const DROPS: readonly Drop[] = ['thinking', 'images', 'tool-results', 'tool-inputs'];

/** How the summary names each, counted. */
export const DROP_NAMES: Readonly<Record<Drop, string>> = {
    thinking: 'thinking blocks',
    images: 'images',
    'tool-results': 'tool results',
    'tool-inputs': 'tool inputs',
};

export const TOOL_RESULT_MARKER = '[redacted: tool result]';
export const TOOL_INPUT_MARKER = '[redacted: tool input]';

const isObject = (value: unknown): value is Json => value !== null && typeof value === 'object' && !Array.isArray(value);

const contentOf = (record: Json): unknown[] | undefined => {
    const content = isObject(record.message) ? record.message.content : undefined;
    return Array.isArray(content) ? content : undefined;
};

/** Thinking blocks emptied (text, signature, redacted data): the player hides thinking unless asked. */
const thinking = (record: Json): number => {
    let count = 0;
    const content = contentOf(record);
    content?.forEach((item, index) => {
        if (!isObject(item)) return;
        if (item.type === 'thinking' && (item.thinking !== '' || item.signature !== undefined)) {
            content[index] = { type: 'thinking', thinking: '' };
            count += 1;
        } else if (item.type === 'redacted_thinking' && item.data !== undefined) {
            content[index] = { type: 'redacted_thinking' };
            count += 1;
        }
    });
    return count;
};

/** Image data: a block keeps its type (the player shows `[Image #1]`), a Read's image its size. */
const images = (record: Json): number => {
    let count = 0;
    const strip = (blocks: unknown[]) =>
        blocks.forEach((item, index) => {
            if (!isObject(item)) return;
            if (item.type === 'image' && Object.keys(item).length > 1) {
                blocks[index] = { type: 'image' };
                count += 1;
            } else if (item.type === 'tool_result' && Array.isArray(item.content)) strip(item.content);
        });
    const content = contentOf(record);
    if (content) strip(content);
    const file = isObject(record.toolUseResult) && isObject(record.toolUseResult.file) ? record.toolUseResult.file : undefined;
    if (file && file.base64 !== undefined) {
        delete file.base64;
        count += 1;
    }
    return count;
};

/** Of a structured result, what stays: its figures, and the short fields presenters branch on or link by. */
const FIGURE_KEYS = new Set(['type', 'status', 'mode', 'code', 'codeText', 'agentId', 'backgroundTaskId']);
const figures = (value: Json): Json => {
    const out: Json = {};
    for (const [key, item] of Object.entries(value)) {
        if (typeof item === 'number' || typeof item === 'boolean') out[key] = item;
        else if (typeof item === 'string' && FIGURE_KEYS.has(key)) out[key] = item;
        else if (isObject(item)) out[key] = figures(item);
    }
    return out;
};

/** Tool results: their content becomes a marker; their structured result keeps only figures ("Read 48 lines"). */
const toolResults = (record: Json): number => {
    let count = 0;
    const content = contentOf(record);
    content?.forEach((item, index) => {
        if (!isObject(item) || item.type !== 'tool_result') return;
        content[index] = { ...item, content: TOOL_RESULT_MARKER };
        count += 1;
    });
    if (count > 0 || record.toolUseResult !== undefined) {
        if (isObject(record.toolUseResult)) record.toolUseResult = figures(record.toolUseResult);
        else delete record.toolUseResult;
    }
    return count;
};

/** Of a tool call's input, what stays as it is: which kind of sub-agent or skill, and a todo's state. */
const INPUT_KEYS = new Set(['subagent_type', 'skill', 'status']);
const maskInput = (value: unknown, key?: string): unknown => {
    if (typeof value === 'string') return key !== undefined && INPUT_KEYS.has(key) ? value : TOOL_INPUT_MARKER;
    if (Array.isArray(value)) return value.map((item) => maskInput(item));
    if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, maskInput(item, name)]));
    return value;
};

/** Tool inputs: every string in a call's input becomes a marker (commands, paths, edits); the calls stay. */
const toolInputs = (record: Json): number => {
    let count = 0;
    const content = contentOf(record);
    content?.forEach((item, index) => {
        if (!isObject(item) || item.type !== 'tool_use' || !isObject(item.input)) return;
        content[index] = { ...item, input: maskInput(item.input) };
        count += 1;
    });
    return count;
};

export const DROPPERS: Readonly<Record<Drop, (record: Json) => number>> = {
    thinking,
    images,
    'tool-results': toolResults,
    'tool-inputs': toolInputs,
};
