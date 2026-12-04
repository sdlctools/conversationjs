/*
  The shapes the library works with, in three layers:

  1. Raw records: one JSON object per line of a Claude Code session log
     (~/.claude/projects/<project>/<session>.jsonl). Only the fields the
     library reads are typed; everything else is passed through untouched.
  2. Events: what happened in the conversation, normalised (a prompt, a
     piece of assistant text, a tool call with its result, a turn's end).
  3. Lines and frames: what a terminal shows. The player turns events into
     lines over time; a renderer draws frames.
*/

// ---------------------------------------------------------------------------
// 1. Raw records
// ---------------------------------------------------------------------------

export type RawContentBlock =
    | { type: 'text'; text: string }
    | { type: 'thinking'; thinking: string; signature?: string }
    | { type: 'redacted_thinking'; data?: string }
    | { type: 'tool_use'; id: string; name: string; input: Record<string, unknown> }
    | {
          type: 'tool_result';
          tool_use_id: string;
          content?: string | readonly RawContentBlock[];
          is_error?: boolean;
      }
    | { type: 'image'; source?: unknown }
    | { type: string; [key: string]: unknown };

export interface RawRecord {
    type: string;
    subtype?: string;
    uuid?: string;
    parentUuid?: string | null;
    timestamp?: string;
    sessionId?: string;
    cwd?: string;
    version?: string;
    gitBranch?: string;
    isSidechain?: boolean;
    isMeta?: boolean;
    isApiErrorMessage?: boolean;
    isCompactSummary?: boolean;
    message?: {
        id?: string;
        role?: string;
        model?: string;
        content?: string | readonly RawContentBlock[];
        stop_reason?: string | null;
        usage?: { output_tokens?: number; [key: string]: unknown };
    };
    /** The structured result of a tool call, on the `user` record that carries its `tool_result`. */
    toolUseResult?: unknown;
    /** `claude -p` stream-json: the sub-agent call a record belongs to (null on the main conversation). */
    parent_tool_use_id?: string | null;
    /** `system/turn_duration`. */
    durationMs?: number;
    /** `system/*` records. */
    content?: string;
    /** `ai-title` records. */
    aiTitle?: string;
    title?: string;
    [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// 2. Events
// ---------------------------------------------------------------------------

export interface ToolResult {
    /** The result as text (text blocks joined; images counted, not included). */
    text: string;
    isError: boolean;
    /** How many images the result carried. */
    images: number;
    /** Claude Code's structured `toolUseResult` (a patch, a file's line count, stdout…), when the log has one. */
    detail?: unknown;
    /** When the result arrived, ms since the epoch. */
    ts: number;
}

/*
  On the first event of each assistant message (main conversation):
  `outputTokens`, what the message generated, and `totalTokens`, the
  conversation's size once it was written: the request's input + cache read
  + cache write + output. `totalTokens` is the number Claude Code shows at
  the bottom right of its terminal ("565296 tokens").
*/
interface EventBase {
    /** Stable within one session: the record's uuid plus a block index. */
    id: string;
    /** When it happened, ms since the epoch (from the record's timestamp). */
    ts: number;
}

export type TranscriptEvent =
    | (EventBase & { type: 'prompt'; text: string; images: number })
    | (EventBase & { type: 'command'; name: string; args: string; output?: string })
    | (EventBase & { type: 'text'; text: string; outputTokens?: number; totalTokens?: number })
    | (EventBase & { type: 'thinking'; text: string; outputTokens?: number; totalTokens?: number })
    | (EventBase & {
          type: 'tool';
          toolUseId: string;
          name: string;
          input: Record<string, unknown>;
          /** Undefined until the result's record has been read. */
          result?: ToolResult;
          outputTokens?: number;
          totalTokens?: number;
          /** An `Agent`/`Task` call: the sub-agent's work, as far as its log has been read. */
          subagent?: SubagentActivity;
      })
    | (EventBase & { type: 'interrupt' })
    | (EventBase & { type: 'turn-end'; durationMs?: number })
    | (EventBase & { type: 'compact' })
    | (EventBase & { type: 'error'; text: string });

export type ToolEvent = Extract<TranscriptEvent, { type: 'tool' }>;

/** Which sub-agent a log (or a chunk of one) belongs to: its id, and the `Agent` call that started it, when known. */
export interface AgentRef {
    id: string;
    toolUseId?: string;
}

/** What a sub-agent has done so far, read from its own log. */
export interface SubagentActivity {
    id: string;
    /** Its tool calls, in order. */
    tools: { name: string; input: Record<string, unknown> }[];
    /** Its output tokens. */
    tokens: number;
    /** Its first and last records' times (ms since the epoch). */
    startTs?: number;
    endTs?: number;
}

/** What the log says about the session as a whole. */
export interface SessionMeta {
    sessionId?: string;
    cwd?: string;
    gitBranch?: string;
    version?: string;
    model?: string;
    title?: string;
}

// ---------------------------------------------------------------------------
// 3. Lines and frames
// ---------------------------------------------------------------------------

export type SpanStyle = 'bold' | 'italic' | 'code' | 'dim' | 'link';

/** A run of text in one style. */
export interface Span {
    text: string;
    style?: SpanStyle;
}

export type LineKind =
    /** The user's message (highlighted band, `❯` gutter). */
    | 'prompt'
    /** The assistant's words (`●` gutter on the first line). */
    | 'text'
    /** The assistant's thinking, when shown (`∴` gutter, dim). */
    | 'thinking'
    /** A tool call's header: `● Name(arg)`. */
    | 'tool'
    /** A line of a tool's result (`⎿` on the first). */
    | 'result'
    /** Diff lines under an edit. */
    | 'diff-add'
    | 'diff-del'
    | 'diff-ctx'
    /** "… +12 lines" — what was left out. */
    | 'more'
    /** Dim system text: "Conversation compacted", a slash command's output. */
    | 'notice'
    /** Red: an API error, an interruption. */
    | 'error'
    | 'blank';

export type ToolState = 'running' | 'done' | 'error';

export interface Line {
    kind: LineKind;
    spans: readonly Span[];
    /** The first line of a block: it carries the gutter mark (`❯`, `●`, `⎿`). */
    first?: boolean;
    /** A `tool` line: the tool's display name and state. Its `spans` are the argument. */
    tool?: { name: string; state: ToolState };
    /** A diff line: its line number in the file. */
    lineNo?: number;
    /** A `result` line that reports an error. */
    error?: boolean;
    /** The block (a tool call: its header and result) this line belongs to. */
    block?: string;
    /**
     * On a block's first line, when the block was shortened: its full lines
     * (the whole command, every result line), built when asked for. A
     * renderer shows them in place of the block's lines.
     */
    expand?: () => readonly Line[];
}

export type Status =
    { kind: 'idle' } | { kind: 'working'; glyph: string; verb: string; seconds: number; tokens: number } | { kind: 'done'; verb: string; seconds: number };

export interface Frame {
    /**
     * The transcript's settled lines, oldest first. The same array instance
     * grows between frames (append-only) and its line objects never change,
     * so a renderer can memoise per line. Only the first `committedCount`
     * entries belong to this frame.
     */
    committed: readonly Line[];
    committedCount: number;
    /** Lines being drawn now (text streaming in, a tool running). Not yet settled. */
    transient: readonly Line[];
    status: Status;
    /** What is typed into the prompt box. */
    input: string;
    /** Whether the prompt's cursor is drawn (it blinks while waiting). */
    cursor: boolean;
    /** The blink phase, for running tools' bullets. */
    blinkOn: boolean;
    /**
     * The conversation's size in tokens as of what is on screen — Claude
     * Code's bottom-right counter: the last request's input + cache read +
     * cache write + output. Undefined before the first request.
     */
    tokens?: number;
    /**
     * A string that changes whenever anything visible changes — compare it to
     * skip re-rendering identical frames.
     */
    key: string;
}
