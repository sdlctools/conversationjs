import { formatBytes, formatDuration, formatTokens, oneLine, relativePath, truncate } from './text';
import type { Line, SubagentActivity, ToolEvent, ToolResult, ToolState } from './types';

/*
  How each tool call looks, after Claude Code:

    ● Update(src/jobs/importImages.ts)
      ⎿  Updated src/jobs/importImages.ts with 2 additions and 1 removal
          12 -  { id: 'import-product-images' },
          12 +  { id: 'import-product-images', retries: 4,

  A presenter gives a tool's display name, the argument in parentheses and
  the lines under it once the result is in. Unknown tools get a generic
  presenter; any of them can be replaced through the player's `tools`
  option.
*/

export interface Limits {
    /** Result lines shown before "… +N lines". */
    resultLines: number;
    /** Diff lines shown under an edit. */
    diffLines: number;
    /** A tool's argument is cut to this many characters. */
    argChars: number;
    /** A prompt's lines shown before "… +N lines". */
    promptLines: number;
}

export const DEFAULT_LIMITS: Limits = { resultLines: 4, diffLines: 16, argChars: 100, promptLines: 10 };

export interface ToolContext {
    cwd: string | undefined;
    limits: Limits;
    /** All presenters, for drawing tool calls made inside others (a sub-agent's). */
    presenters?: ToolPresenters;
    /** Show everything: the whole command, every result line (a block expanded). */
    expanded?: boolean;
    /** A path relative to the session's working directory. */
    path: (path: unknown) => string;
}

export interface ToolPresenter {
    /** The bold name: "Update" for `Edit`. */
    title?: (input: Record<string, unknown>, ctx: ToolContext) => string;
    /** The argument in parentheses; empty for none. */
    arg?: (input: Record<string, unknown>, ctx: ToolContext) => string;
    /** The lines under the call once its result is in (`result` lines, diffs, "… +N lines"). */
    result?: (result: ToolResult, input: Record<string, unknown>, ctx: ToolContext, event: ToolEvent) => Line[];
    /** Lines under the call while it runs (a sub-agent's latest tool calls). */
    progress?: (event: ToolEvent, ctx: ToolContext) => Line[];
    /** Leave this tool out of the transcript altogether. */
    hidden?: boolean;
}

export type ToolPresenters = Record<string, ToolPresenter>;

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

const str = (value: unknown): string => (typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value));
const num = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const obj = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Lines under a tool call: `⎿` on the first, at most `max` of them, then "… +N lines". */
export const resultLines = (texts: readonly string[], ctx: ToolContext, options: { error?: boolean; max?: number } = {}): Line[] => {
    const max = options.max ?? ctx.limits.resultLines;
    const shown = texts.slice(0, max);
    const lines: Line[] = shown.map((text, index) => ({
        kind: 'result',
        spans: [{ text }],
        first: index === 0,
        ...(options.error ? { error: true } : {}),
    }));
    if (texts.length > max) lines.push(moreLine(texts.length - max));
    return lines;
};

export const moreLine = (count: number): Line => ({ kind: 'more', spans: [{ text: `… +${plural(count, 'line')} (ctrl+o to expand)` }] });

const textLines = (text: string): string[] => {
    const lines = text.replace(/\r\n/g, '\n').replace(/\n+$/, '').split('\n');
    return lines.length === 1 && lines[0] === '' ? [] : lines;
};

interface Hunk {
    oldStart: number;
    newStart: number;
    lines: string[];
}

const hunksOf = (patch: unknown): Hunk[] =>
    Array.isArray(patch)
        ? patch
              .map(obj)
              .filter((hunk) => Array.isArray(hunk.lines))
              .map((hunk) => ({ oldStart: num(hunk.oldStart) ?? 1, newStart: num(hunk.newStart) ?? 1, lines: (hunk.lines as unknown[]).map(str) }))
        : [];

/** "Updated path with 2 additions and 1 removal", then the diff with line numbers. */
export const diffLines = (path: string, hunks: readonly Hunk[], ctx: ToolContext, verb = 'Updated'): Line[] => {
    let added = 0;
    let removed = 0;
    const body: Line[] = [];
    hunks.forEach((hunk, index) => {
        if (index > 0) body.push({ kind: 'diff-ctx', spans: [{ text: '...' }] });
        let oldNo = hunk.oldStart;
        let newNo = hunk.newStart;
        for (const raw of hunk.lines) {
            const sign = raw[0];
            const text = raw.slice(1);
            if (sign === '+') {
                added += 1;
                body.push({ kind: 'diff-add', spans: [{ text }], lineNo: newNo++ });
            } else if (sign === '-') {
                removed += 1;
                body.push({ kind: 'diff-del', spans: [{ text }], lineNo: oldNo++ });
            } else if (sign === ' ') {
                body.push({ kind: 'diff-ctx', spans: [{ text }], lineNo: newNo++ });
                oldNo += 1;
            }
        }
    });
    const parts = [added ? plural(added, 'addition') : '', removed ? plural(removed, 'removal') : ''].filter(Boolean).join(' and ');
    const summary = resultLines([`${verb} ${path}${parts ? ` with ${parts}` : ''}`], ctx);
    const shown = body.slice(0, ctx.limits.diffLines);
    return [...summary, ...shown, ...(body.length > shown.length ? [moreLine(body.length - shown.length)] : [])];
};

/** An edit's diff from its old and new strings, when the log has no patch. */
const naiveHunk = (oldString: string, newString: string): Hunk => ({
    oldStart: 1,
    newStart: 1,
    lines: [...textLines(oldString).map((line) => `-${line}`), ...textLines(newString).map((line) => `+${line}`)],
});

const errorLines = (result: ToolResult, ctx: ToolContext): Line[] => {
    const text = result.text.replace(/<\/?tool_use_error>/g, '').trim();
    if (/^The user doesn't want to proceed/.test(text)) return resultLines(['Rejected by user'], ctx, { error: true });
    const lines = textLines(text);
    return resultLines(lines.length ? lines : ['Error'], ctx, { error: true });
};

/** The generic result: its text's first lines, or "(No content)". */
const genericResult = (result: ToolResult, ctx: ToolContext): Line[] => {
    if (result.isError) return errorLines(result, ctx);
    const lines = textLines(result.text);
    if (result.images) lines.push(...Array.from({ length: result.images }, () => '[Image]'));
    return resultLines(lines.length ? lines : ['(No content)'], ctx);
};

/** `key: "value", n: 3` — the generic argument. */
const compactArgs = (input: Record<string, unknown>, ctx: ToolContext): string =>
    truncate(
        Object.entries(input)
            .filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))
            .map(([key, value]) => `${key}: ${typeof value === 'string' ? JSON.stringify(ctx.expanded ? value : oneLine(value, 60)) : String(value)}`)
            .join(', '),
        ctx.limits.argChars,
    );

// ---------------------------------------------------------------------------
// The built-in presenters
// ---------------------------------------------------------------------------

const edit: ToolPresenter = {
    title: () => 'Update',
    arg: (input, ctx) => ctx.path(input.file_path),
    result: (result, input, ctx) => {
        if (result.isError) return errorLines(result, ctx);
        const detail = obj(result.detail);
        let hunks = hunksOf(detail.structuredPatch);
        if (!hunks.length) {
            const edits = Array.isArray(input.edits) ? input.edits.map(obj) : [input];
            hunks = edits.map((one) => naiveHunk(str(one.old_string), str(one.new_string)));
        }
        return diffLines(ctx.path(input.file_path), hunks, ctx);
    },
};

export const BUILTIN_TOOLS: ToolPresenters = {
    Bash: {
        arg: (input, ctx) => (ctx.expanded ? str(input.command).trim() : oneLine(str(input.command), ctx.limits.argChars)),
        result: (result, _input, ctx) => {
            const detail = obj(result.detail);
            if (typeof detail.stdout === 'string' || typeof detail.stderr === 'string') {
                const lines = [...textLines(str(detail.stdout)), ...textLines(str(detail.stderr))];
                if (detail.interrupted === true) lines.push('Interrupted');
                if (result.isError) return resultLines(lines.length ? lines : ['Error'], ctx, { error: true });
                if (!lines.length)
                    return resultLines([detail.backgroundTaskId ? `Running in the background (${str(detail.backgroundTaskId)})` : '(No content)'], ctx);
                return resultLines(lines, ctx);
            }
            return genericResult(result, ctx);
        },
    },
    Read: {
        arg: (input, ctx) => ctx.path(input.file_path),
        result: (result, _input, ctx) => {
            if (result.isError) return errorLines(result, ctx);
            const detail = obj(result.detail);
            const file = obj(detail.file);
            if (detail.type === 'image') return resultLines([`Read image (${formatBytes(num(file.originalSize) ?? 0)})`], ctx);
            const lines = num(file.numLines) ?? textLines(result.text).length;
            // Expanded: what was read, as the model saw it.
            if (ctx.expanded && result.text.trim()) return resultLines([`Read ${plural(lines, 'line')}`, ...textLines(result.text)], ctx);
            return resultLines([`Read ${plural(lines, 'line')}`], ctx);
        },
    },
    Edit: edit,
    MultiEdit: edit,
    Write: {
        arg: (input, ctx) => ctx.path(input.file_path),
        result: (result, input, ctx) => {
            if (result.isError) return errorLines(result, ctx);
            const detail = obj(result.detail);
            const hunks = hunksOf(detail.structuredPatch);
            const path = ctx.path(input.file_path);
            if (detail.type === 'update' && hunks.length) return diffLines(path, hunks, ctx);
            const content = textLines(str(input.content));
            const shown = content.slice(0, ctx.limits.resultLines);
            return [
                ...resultLines([`Wrote ${plural(content.length, 'line')} to ${path}`], ctx),
                ...shown.map((text, index): Line => ({ kind: 'diff-ctx', spans: [{ text }], lineNo: index + 1 })),
                ...(content.length > shown.length ? [moreLine(content.length - shown.length)] : []),
            ];
        },
    },
    Grep: {
        title: () => 'Search',
        arg: (input, ctx) =>
            truncate(
                [`pattern: ${JSON.stringify(str(input.pattern))}`, input.path ? `path: ${JSON.stringify(ctx.path(input.path))}` : '']
                    .filter(Boolean)
                    .join(', '),
                ctx.limits.argChars,
            ),
        result: (result, _input, ctx) => {
            if (result.isError) return errorLines(result, ctx);
            const detail = obj(result.detail);
            if (detail.mode === 'content' && num(detail.numLines) !== undefined) return resultLines([`Found ${plural(num(detail.numLines)!, 'line')}`], ctx);
            if (num(detail.numFiles) !== undefined) return resultLines([`Found ${plural(num(detail.numFiles)!, 'file')}`], ctx);
            return genericResult(result, ctx);
        },
    },
    Glob: {
        title: () => 'Search',
        arg: (input, ctx) =>
            truncate(
                `pattern: ${JSON.stringify(str(input.pattern))}${input.path ? `, path: ${JSON.stringify(ctx.path(input.path))}` : ''}`,
                ctx.limits.argChars,
            ),
        result: (result, _input, ctx) => {
            if (result.isError) return errorLines(result, ctx);
            const files = num(obj(result.detail).numFiles);
            return files !== undefined ? resultLines([`Found ${plural(files, 'file')}`], ctx) : genericResult(result, ctx);
        },
    },
    WebFetch: {
        title: () => 'Fetch',
        arg: (input, ctx) => truncate(str(input.url), ctx.limits.argChars),
        result: (result, _input, ctx) => {
            if (result.isError) return errorLines(result, ctx);
            const detail = obj(result.detail);
            const bytes = num(detail.bytes);
            return bytes !== undefined
                ? resultLines([`Received ${formatBytes(bytes)} (${str(detail.code)} ${str(detail.codeText)})`.trim()], ctx)
                : genericResult(result, ctx);
        },
    },
    WebSearch: {
        title: () => 'Web Search',
        arg: (input, ctx) => truncate(JSON.stringify(str(input.query)), ctx.limits.argChars),
        result: (result, _input, ctx) => {
            if (result.isError) return errorLines(result, ctx);
            const detail = obj(result.detail);
            const count = num(detail.searchCount) ?? 1;
            const seconds = num(detail.durationSeconds);
            return resultLines([`Did ${plural(count, 'search', 'searches')}${seconds !== undefined ? ` in ${formatDuration(seconds)}` : ''}`], ctx);
        },
    },
    Task: {
        title: (input) => str(input.subagent_type) || 'Task',
        arg: (input, ctx) => truncate(str(input.description), ctx.limits.argChars),
        // While it runs, as Claude Code shows it: the sub-agent's latest tool calls, and how many came before.
        progress: (event, ctx) => (event.subagent ? subagentLines(event.subagent, ctx, ctx.expanded ? Infinity : 3) : []),
        result: (result, _input, ctx, event) => {
            if (result.isError) return errorLines(result, ctx);
            const detail = obj(result.detail);
            const activity = event.subagent;
            if (detail.status === 'async_launched' || detail.isAsync === true) {
                return [...resultLines(['Running in the background'], ctx), ...(activity && ctx.expanded ? subagentLines(activity, ctx, Infinity, false) : [])];
            }
            // "Done (12 tool uses · 34.5k tokens · 1m 2s)": Claude Code's figures, else what the sub-agent's log shows.
            const uses = num(detail.totalToolUseCount) ?? activity?.tools.length;
            const tokens = num(detail.totalTokens) ?? activity?.tokens;
            const ms =
                num(detail.totalDurationMs) ??
                (activity?.startTs !== undefined && activity.endTs !== undefined ? activity.endTs - activity.startTs : undefined);
            const parts = [
                uses !== undefined ? plural(uses, 'tool use') : '',
                tokens ? `${formatTokens(tokens)} tokens` : '',
                ms !== undefined ? formatDuration(ms / 1000) : '',
            ].filter(Boolean);
            const done = resultLines([parts.length ? `Done (${parts.join(' · ')})` : 'Done'], ctx);
            return ctx.expanded && activity ? [...done, ...subagentLines(activity, ctx, Infinity, false)] : done;
        },
    },
    TodoWrite: {
        title: () => 'Update Todos',
        arg: () => '',
        result: (result, input, ctx) => {
            if (result.isError) return errorLines(result, ctx);
            const todos = Array.isArray(input.todos) ? input.todos.map(obj) : [];
            return todos.map((todo, index): Line => ({
                kind: 'result',
                first: index === 0,
                spans: [
                    {
                        text: `${todo.status === 'completed' ? '☒' : '☐'} ${str(todo.content)}`,
                        ...(todo.status === 'in_progress' ? { style: 'bold' as const } : todo.status === 'completed' ? { style: 'dim' as const } : {}),
                    },
                ],
            }));
        },
    },
    AskUserQuestion: {
        title: () => "User answered Claude's questions:",
        arg: () => '',
        result: (result, _input, ctx) => {
            if (result.isError) return errorLines(result, ctx);
            const answers = obj(obj(result.detail).answers);
            const lines = Object.entries(answers).map(([question, answer]) => `· ${oneLine(question, 60)} → ${oneLine(str(answer), 60)}`);
            return lines.length ? resultLines(lines, ctx, { max: 8 }) : genericResult(result, ctx);
        },
    },
    Skill: {
        arg: (input) => str(input.skill),
        result: (result, _input, ctx) => (result.isError ? errorLines(result, ctx) : resultLines(['Successfully loaded skill'], ctx)),
    },
};
BUILTIN_TOOLS.Agent = BUILTIN_TOOLS.Task!;

/** A sub-agent's tool calls as lines under its call: the last `max`, and "+N more tool uses" for the rest. */
const subagentLines = (activity: SubagentActivity, ctx: ToolContext, max: number, first = true): Line[] => {
    const presenters = ctx.presenters ?? BUILTIN_TOOLS;
    const calls = activity.tools.slice(Math.max(0, activity.tools.length - max));
    const lines = calls.map((call, index): Line => {
        const presenter = presenters[call.name] ?? {};
        const title = presenter.title?.(call.input, ctx) ?? mcpTitle(call.name) ?? call.name;
        const arg = (presenter.arg ?? GENERIC.arg)(call.input, { ...ctx, expanded: false });
        return { kind: 'result', first: first && index === 0, spans: [{ text: title, style: 'bold' }, ...(arg ? [{ text: `(${arg})` }] : [])] };
    });
    const hidden = activity.tools.length - calls.length;
    if (hidden > 0) lines.push({ kind: 'more', spans: [{ text: `+${plural(hidden, 'more tool use')}` }] });
    return lines;
};

const mcpTitle = (name: string): string | undefined => {
    const match = /^mcp__(.+?)__(.+)$/.exec(name);
    return match ? `${match[1]} - ${match[2]} (MCP)` : undefined;
};

const GENERIC: Required<Pick<ToolPresenter, 'arg' | 'result'>> = {
    arg: compactArgs,
    result: (result, _input, ctx) => genericResult(result, ctx),
};

/** A tool call as lines: its header, and — once the result is in — the result under it. */
/** No limit: what an expanded block shows. */
const UNLIMITED: Limits = { resultLines: Infinity, diffLines: Infinity, argChars: Infinity, promptLines: Infinity };

/**
 * A tool call as lines: its header, and — once the result is in — the
 * result under it. Every line carries the call's `block` id; when the lines
 * were shortened (a long command, "… +N lines"), the header's `expand()`
 * builds the full ones.
 */
export const presentTool = (event: ToolEvent, presenters: ToolPresenters, ctx: ToolContext, running: boolean): Line[] => {
    const presenter = presenters[event.name] ?? {};
    const title = presenter.title?.(event.input, ctx) ?? mcpTitle(event.name) ?? event.name;
    const arg = (presenter.arg ?? GENERIC.arg)(event.input, ctx);
    const state: ToolState = running ? 'running' : event.result?.isError ? 'error' : 'done';
    const block = event.id;
    const header: Line = { kind: 'tool', first: true, block, tool: { name: title, state }, spans: arg ? [{ text: arg }] : [] };
    if (running || !event.result) return [header, ...(presenter.progress?.(event, ctx) ?? []).map((line): Line => ({ ...line, block }))];
    const body = (presenter.result ?? GENERIC.result)(event.result, event.input, ctx, event).map((line): Line => ({ ...line, block }));
    if (!ctx.expanded) {
        const full = { ...ctx, expanded: true, limits: UNLIMITED };
        const fullArg = (presenter.arg ?? GENERIC.arg)(event.input, full);
        const shortened =
            fullArg !== arg ||
            body.some((line) => line.kind === 'more') ||
            (event.name === 'Read' && event.result.text.trim() !== '') ||
            (event.subagent?.tools.length ?? 0) > 0;
        if (shortened) {
            let built: Line[] | undefined;
            header.expand = () => (built ??= presentTool(event, presenters, full, false));
        }
    }
    return [header, ...body];
};

export const toolContext = (cwd: string | undefined, limits: Limits, presenters?: ToolPresenters): ToolContext => ({
    cwd,
    limits,
    presenters,
    path: (path) => relativePath(str(path), cwd),
});
