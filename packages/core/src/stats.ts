import { isSubagentRecord, TranscriptParser } from './parser';
import { addUsage, contextWindowOf, emptyUsage, promptTokens, requestCost, type PriceTable, type TokenUsage } from './pricing';
import type { Skipped } from './protocol';
import type { TranscriptSource } from './sources';
import type { AgentRef, RawRecord, SessionMeta, TranscriptEvent } from './types';

/*
  A conversation's figures: tokens, API-equivalent cost, the context's size
  against the model's window, the cache, tools, timing, compactions and the
  plan's rate-limit windows.

  Two ways to use it:
  - final: `computeStats(jsonl)` reads a whole log and returns the figures;
  - live: a `StatsTracker` reads a log as it grows (`write`, or `connect` a
    source), `subscribe` is told when the figures change, and `at(ts)`
    gives them as of any moment — to follow the context through a replay.

  It reads both of Claude Code's formats: a session log
  (~/.claude/projects/<project>/<session>.jsonl) and `claude -p
  --output-format stream-json`.

  How the figures are counted (after jira-sdlc-web's core/run_costs.py):
  - a **request** is one assistant message, counted once per `message.id`
    (Claude Code writes a line per content block, each repeating the usage;
    the last is the fullest);
  - a request's **context** is the whole prompt it sent: uncached input +
    cache read + cache writes; the last request's is the conversation's
    size now;
  - **sub-agents'** requests (`isSidechain`, or `parent_tool_use_id` in
    stream-json) are counted apart and kept out of the context. A session
    log keeps a sub-agent's work in its own file (<session>/subagents/);
    feed those files too to count it, or compare with `reported`, Claude
    Code's own running totals, which include it;
  - **cost** is API-equivalent (see pricing.ts); a model without prices has
    no cost, and `cost.complete` says whether every request was priced;
  - a **cache miss** is a request, after the first, that read less than
    half of the previous request's context from the cache: the cache had
    expired (a long pause) or the prompt's prefix changed.
*/

export interface StatsOptions {
    /** Prices per model (default: the Claude API's list prices, `DEFAULT_PRICES`). */
    prices?: PriceTable;
    /** Context windows per model, overriding the defaults (`DEFAULT_CONTEXT_WINDOWS`). */
    contextWindows?: Record<string, number>;
    /**
     * K: API-equivalent dollars per 1% of the plan's 5-hour window, measured
     * on your account. With it, `cost.fiveHourWindowPercent` estimates the
     * share of the window the conversation used.
     */
    windowK?: number;
    /**
     * How to bill a cache write whose usage doesn't say 5 minutes or 1 hour
     * (older logs): `'1h'` (default) as Claude Code does — it writes its cache
     * with the 1-hour TTL — or `'5m'`, the API's default TTL.
     */
    unsplitCacheWrites?: '1h' | '5m';
}

/** One API request of the main conversation. */
export interface RequestSample {
    /** `message.id`. */
    id: string;
    ts: number;
    model: string;
    /** The user turn it belongs to (0 before the first prompt). */
    turn: number;
    usage: TokenUsage;
    /** The whole prompt it sent: input + cache read + cache writes. */
    context: number;
    /** `context` + output: the conversation's size once the reply was written — Claude Code's bottom-right counter. */
    tokens: number;
    thinkingTokens: number;
    speed: string;
    webSearches: number;
    /** Undefined for a model without prices. */
    costUsd: number | undefined;
    /** Running totals of the main conversation after this request. */
    total: { requests: number; usage: TokenUsage; costUsd: number };
}

export interface ModelTotals {
    model: string;
    requests: number;
    usage: TokenUsage;
    thinkingTokens: number;
    webSearches: number;
    /** Undefined when the model has no prices. */
    costUsd: number | undefined;
}

export interface TurnStats {
    /** 1 for the first prompt; 0 for work before any prompt. */
    index: number;
    startTs: number;
    endTs: number;
    /** As Claude Code measured it (`turn_duration`), else from the timestamps. */
    durationMs: number;
    requests: number;
    usage: TokenUsage;
    costUsd: number;
    /** The context at the turn's first and last request. */
    contextStart: number;
    contextEnd: number;
    toolCalls: number;
}

export interface ToolStats {
    name: string;
    calls: number;
    errors: number;
}

export interface Compaction {
    ts: number;
    trigger: string;
    /** The context before and after, when Claude Code recorded them. */
    preTokens?: number;
    postTokens?: number;
}

export interface RateLimitWindow {
    /** 0..1 of the window used. */
    utilization: number;
    /** When it resets, ms since the epoch. */
    resetsAt?: number;
    status?: string;
}

/**
 * Claude Code's own running totals: `cost-state` in a session log (for the
 * process that wrote it: after a resume, only since then), `result` in
 * stream-json (for the run; a resumed run's include the session's earlier
 * runs). Sub-agents and background agents included.
 */
export interface ReportedTotals {
    source: 'cost-state' | 'result';
    /** Claude Code's own estimate, from its bundled price table. */
    costUsd?: number;
    /** The same tokens priced with this library's table (per model); undefined if a model has no prices. */
    computedUsd?: number;
    durationMs?: number;
    apiDurationMs?: number;
    linesAdded?: number;
    linesRemoved?: number;
    turns?: number;
    byModel: { model: string; costUsd?: number; contextWindow?: number; usage: TokenUsage; thinkingTokens?: number; webSearches: number }[];
}

export interface ConversationStats {
    format: 'session' | 'stream' | 'unknown';
    session: SessionMeta & { models: string[] };
    time: {
        start?: number;
        end?: number;
        /** From the first record to the last. */
        wallClockMs: number;
        /** The sum of the turns' durations: the time the agent worked. */
        activeMs: number;
    };
    counts: {
        /** What the user typed (prompts, not slash commands). */
        prompts: number;
        /** Turns that ended (the agent stopped and handed back). */
        turns: number;
        /** Main-conversation API requests. */
        requests: number;
        subagentRequests: number;
        interruptions: number;
        apiErrors: number;
    };
    tokens: {
        /**
         * Whether requests' output counts are final. In `claude -p` stream-json
         * each assistant event carries the usage from its message's start, so
         * output is a fraction of the real count until the `result` record
         * (see `reported`); input, cache and context figures are complete.
         */
        outputComplete: boolean;
        /** The main conversation's. */
        main: TokenUsage;
        subagents: TokenUsage;
        thinking: number;
        webSearches: number;
    };
    cost: {
        /**
         * API-equivalent dollars for the conversation: over the requests read
         * (`basis: 'requests'`), or — for stream-json once its `result` is in,
         * whose per-request output counts are partial — Claude Code's final
         * token totals priced with the same table (`basis: 'reported'`).
         */
        usd: number;
        basis: 'requests' | 'reported';
        /** Over the priced requests read, main + sub-agents. */
        requestsUsd: number;
        mainUsd: number;
        subagentUsd: number;
        /** Every request was priced (no model without prices). */
        complete: boolean;
        unpricedModels: string[];
        byModel: ModelTotals[];
        /** `usd` ÷ K, when `windowK` is given: the share of the plan's 5-hour window, in percent. */
        fiveHourWindowPercent?: number;
    };
    context: {
        /** The last request's prompt (input + cache read + cache write): what the model was sent. */
        current: number;
        /** `current` + the last reply's output: the conversation's size now, as Claude Code's counter shows it. */
        tokens: number;
        peak: number;
        /** The model's context window, when known. */
        window?: number;
        /** `current` ÷ `window`, in percent. */
        percent?: number;
        model?: string;
        compactions: Compaction[];
    };
    cache: {
        /** Cache reads ÷ everything prompted, main conversation. */
        hitRate: number;
        misses: { ts: number; context: number; read: number }[];
        /** When the cache likely expires: an hour after the last request if it wrote with the 1-hour TTL, else 5 minutes. */
        warmUntil?: number;
    };
    tools: { calls: number; errors: number; byName: ToolStats[] };
    turns: TurnStats[];
    /** The main conversation's requests, in order: the timeline for charts. */
    requests: readonly RequestSample[];
    /** The plan's windows (stream-json `rate_limit_event`, newest). */
    rateLimits?: { fiveHour?: RateLimitWindow; sevenDay?: RateLimitWindow; at?: number };
    reported?: ReportedTotals;
    /**
     * The figures don't cover the whole log: its first `bytes` (holding `turns`
     * prompts) weren't read — a stream that started from its last turns. The
     * context and Claude Code's counter are right (they come from the last
     * request); totals cover only what was read.
     */
    skipped?: Skipped;
}

/** The figures as of one moment of the conversation (`StatsTracker.at`). */
export interface StatsPoint {
    ts: number;
    turn: number;
    requests: number;
    context: number;
    /** Claude Code's counter as of then: the last request's context + its output. */
    tokens: number;
    window?: number;
    percent?: number;
    usage: TokenUsage;
    costUsd: number;
}

// ---------------------------------------------------------------------------

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
const obj = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
const opt = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);

/**
 * A request's usage from the API's `usage` object. A cache write without the
 * 5-minute/1-hour split counts as `unsplit` (default 1 hour, as Claude Code
 * prices it).
 */
export const usageFromApi = (raw: unknown, unsplit: '1h' | '5m' = '1h'): TokenUsage => {
    const usage = obj(raw);
    const split = usage.cache_creation && typeof usage.cache_creation === 'object' ? obj(usage.cache_creation) : undefined;
    const written = num(usage.cache_creation_input_tokens);
    return {
        input: num(usage.input_tokens),
        cacheRead: num(usage.cache_read_input_tokens),
        cacheWrite5m: split ? num(split.ephemeral_5m_input_tokens) : unsplit === '5m' ? written : 0,
        cacheWrite1h: split ? num(split.ephemeral_1h_input_tokens) : unsplit === '1h' ? written : 0,
        output: num(usage.output_tokens),
    };
};

const MISS_SHARE = 0.5;
const WARM_1H = 60 * 60_000;
const WARM_5M = 5 * 60_000;

interface Pending {
    sample: RequestSample;
    subagent: boolean;
    /** The cost and usage this request added to its model's and the totals. */
    counted: { usage: TokenUsage; costUsd: number | undefined; thinking: number; webSearches: number } | undefined;
}

/**
 * **The figures of a conversation, kept up to date as it is read.** Feed it
 * JSONL text (`write`, any chunking), records (`addRecord`), or a source
 * (`connect`); read `snapshot()`, or `at(ts)` for a moment.
 */
export class StatsTracker {
    private readonly parser: TranscriptParser;
    private readonly options: StatsOptions;
    private format: ConversationStats['format'] = 'unknown';
    private readonly main: RequestSample[] = [];
    private readonly byId = new Map<string, Pending>();
    private readonly models = new Map<string, ModelTotals>();
    private readonly subModels = new Map<string, ModelTotals>();
    private readonly unpriced = new Set<string>();
    private mainUsage = emptyUsage();
    private subUsage = emptyUsage();
    private mainCost = 0;
    private subCost = 0;
    private thinking = 0;
    private webSearches = 0;
    private subRequests = 0;
    private turn = 0;
    private prompts = 0;
    private interruptions = 0;
    private apiErrors = 0;
    private peak = 0;
    private firstTs: number | undefined;
    private lastTs: number | undefined;
    private readonly turnEnds: { turn: number; ts: number; durationMs?: number }[] = [];
    private readonly tools = new Map<string, ToolStats>();
    private toolCalls = 0;
    private toolErrors = 0;
    private readonly toolTurn = new Map<string, number>();
    private readonly compactions: Compaction[] = [];
    /** Cache misses, by request id (a request's usage can be replaced by a later copy). */
    private readonly misses = new Map<string, ConversationStats['cache']['misses'][number]>();
    private readonly seenEvents = new WeakSet<TranscriptEvent>();
    private rateLimits: ConversationStats['rateLimits'];
    private reported: ReportedTotals | undefined;
    private reportedWindows = new Map<string, number>();
    private version = 0;
    private cached: { version: number; stats: ConversationStats } | undefined;
    private readonly listeners = new Set<() => void>();
    private wrote1h = false;
    private skipped: Skipped | undefined;

    constructor(options: StatsOptions = {}) {
        this.options = options;
        this.parser = new TranscriptParser({
            onRecord: (record, effects) => {
                this.events(effects);
                this.record(record);
            },
        });
    }

    /** Feed JSONL text, in any chunks; `agent`: a sub-agent's log (its requests count as sub-agents'). */
    write(chunk: string, options: { agent?: AgentRef } = {}): void {
        this.parser.write(chunk, options);
    }

    /** Feed records already parsed. */
    addRecords(records: readonly RawRecord[]): void {
        this.parser.addRecords(records);
    }

    /** The log is complete (closes a turn that never logged its end). */
    end(): void {
        // A last line without a newline arrives through onRecord; the turn closed at the end comes from no record.
        const change = this.parser.end();
        this.events({ added: change.added.filter((event) => !this.seenEvents.has(event)), updated: [] });
    }

    /**
     * The log was read from part-way: its first `skipped.bytes` (with
     * `skipped.turns` prompts) aren't here. Turns keep their numbers in the
     * whole log, and the snapshot says its totals are partial. Call before
     * writing.
     */
    skip(skipped: Skipped): void {
        this.skipped = skipped;
        if (skipped.turns !== undefined && this.turn === 0) this.turn = skipped.turns;
        this.changed();
    }

    /** Read `source` into the tracker; the function returned stops it. */
    connect(source: TranscriptSource, onError?: (error: unknown) => void): () => void {
        return source.start({
            write: (chunk, options) => this.write(chunk, { agent: options?.agent }),
            records: (records) => this.addRecords(records),
            historyEnd: () => {},
            end: () => this.end(),
            error: (error) => onError?.(error),
            info: (info) => info.skipped && this.skip(info.skipped),
        });
    }

    /** Told whenever the figures change. */
    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    get meta(): SessionMeta {
        return this.parser.meta;
    }

    private changed() {
        this.version += 1;
        for (const listener of this.listeners) listener();
    }

    // --- records -----------------------------------------------------------

    private record(record: RawRecord) {
        const ts = record.timestamp ? Date.parse(record.timestamp) : Number.NaN;
        if (Number.isFinite(ts)) {
            this.firstTs = Math.min(this.firstTs ?? ts, ts);
            this.lastTs = Math.max(this.lastTs ?? ts, ts);
        }
        if (this.format === 'unknown') {
            // Session logs now carry `session_id` too, beside `sessionId`: stream-json's records have only the former.
            if (
                (typeof record.session_id === 'string' && typeof record.sessionId !== 'string') ||
                record.type === 'result' ||
                record.type === 'rate_limit_event'
            )
                this.format = 'stream';
            else if (typeof record.sessionId === 'string' && (record.type === 'user' || record.type === 'assistant')) this.format = 'session';
        }
        switch (record.type) {
            case 'assistant':
                this.request(record, Number.isFinite(ts) ? ts : (this.lastTs ?? 0));
                break;
            case 'system':
                if (record.subtype === 'compact_boundary') {
                    const meta = obj(record.compactMetadata);
                    this.compactions.push({
                        ts: Number.isFinite(ts) ? ts : (this.lastTs ?? 0),
                        trigger: typeof meta.trigger === 'string' ? meta.trigger : 'auto',
                        preTokens: opt(meta.preTokens),
                        postTokens: opt(meta.postTokens),
                    });
                    this.changed();
                }
                break;
            case 'cost-state':
                this.report('cost-state', {
                    costUsd: opt(record.totalCostUSD),
                    durationMs: opt(record.totalDuration),
                    apiDurationMs: opt(record.totalAPIDuration),
                    linesAdded: opt(record.totalLinesAdded),
                    linesRemoved: opt(record.totalLinesRemoved),
                    modelUsage: record.modelUsage,
                });
                break;
            case 'result':
                this.report('result', {
                    costUsd: opt(record.total_cost_usd),
                    durationMs: opt(record.duration_ms),
                    apiDurationMs: opt(record.duration_api_ms),
                    turns: opt(record.num_turns),
                    modelUsage: record.modelUsage,
                });
                break;
            case 'rate_limit_event': {
                const windows = obj(obj(record.rate_limit_info).unifiedWindows);
                const read = (value: unknown): RateLimitWindow | undefined => {
                    const window = obj(value);
                    if (typeof window.utilization !== 'number') return undefined;
                    return {
                        utilization: window.utilization,
                        resetsAt: opt(window.resetsAt) !== undefined ? num(window.resetsAt) * 1000 : undefined,
                        status: typeof window.status === 'string' ? window.status : undefined,
                    };
                };
                this.rateLimits = { fiveHour: read(windows.five_hour), sevenDay: read(windows.seven_day), at: Number.isFinite(ts) ? ts : this.lastTs };
                this.changed();
                break;
            }
        }
    }

    private report(source: ReportedTotals['source'], raw: { modelUsage: unknown } & Omit<ReportedTotals, 'byModel' | 'source' | 'computedUsd'>) {
        let computedUsd: number | undefined = 0;
        const byModel = Object.entries(obj(raw.modelUsage)).map(([model, value]) => {
            const totals = obj(value);
            const contextWindow = opt(totals.contextWindow);
            if (contextWindow) this.reportedWindows.set(model, contextWindow);
            const split = totals.cacheCreationEphemeral5mInputTokens !== undefined || totals.cacheCreationEphemeral1hInputTokens !== undefined;
            const unsplit = this.options.unsplitCacheWrites ?? '1h';
            const written = num(totals.cacheCreationInputTokens);
            const usage: TokenUsage = {
                input: num(totals.inputTokens),
                cacheRead: num(totals.cacheReadInputTokens),
                cacheWrite5m: split ? num(totals.cacheCreationEphemeral5mInputTokens) : unsplit === '5m' ? written : 0,
                cacheWrite1h: split ? num(totals.cacheCreationEphemeral1hInputTokens) : unsplit === '1h' ? written : 0,
                output: num(totals.outputTokens),
            };
            const webSearches = num(totals.webSearchRequests);
            // Totals, not requests: long-prompt tiers (Haiku 5.5) can't apply, so they price at the base tier.
            const usd = requestCost(usage, model, { prices: this.options.prices, webSearches, promptTokensOverride: 0 });
            computedUsd = usd === undefined || computedUsd === undefined ? undefined : computedUsd + usd;
            return { model, costUsd: opt(totals.costUSD), contextWindow, usage, thinkingTokens: opt(totals.thinkingTokens), webSearches };
        });
        const { modelUsage: _, ...rest } = raw;
        this.reported = { source, ...rest, computedUsd: byModel.length ? computedUsd : undefined, byModel };
        this.changed();
    }

    private request(record: RawRecord, ts: number) {
        const message = record.message;
        const model = typeof message?.model === 'string' ? message.model : '';
        if (!message?.usage || !model || model.startsWith('<')) return;
        const subagent = isSubagentRecord(record);
        const id = message.id ?? record.uuid ?? `r${this.byId.size}`;
        const usage = usageFromApi(message.usage, this.options.unsplitCacheWrites);
        const raw = obj(message.usage);
        const thinkingTokens = num(obj(raw.output_tokens_details).thinking_tokens);
        const speed = typeof raw.speed === 'string' ? raw.speed : 'standard';
        const geo = typeof raw.inference_geo === 'string' ? raw.inference_geo : '';
        const webSearches = num(obj(raw.server_tool_use).web_search_requests);
        const costUsd = requestCost(usage, model, { prices: this.options.prices, speed, geo, webSearches });

        let pending = this.byId.get(id);
        if (!pending) {
            const sample: RequestSample = {
                id,
                ts,
                model,
                turn: this.turn,
                usage,
                context: promptTokens(usage),
                tokens: promptTokens(usage) + usage.output,
                thinkingTokens,
                speed,
                webSearches,
                costUsd,
                total: { requests: 0, usage: emptyUsage(), costUsd: 0 },
            };
            pending = { sample, subagent, counted: undefined };
            this.byId.set(id, pending);
            if (subagent) this.subRequests += 1;
            else this.main.push(sample);
        } else {
            // The same message again (another content block): its usage replaces what was counted.
            Object.assign(pending.sample, {
                usage,
                context: promptTokens(usage),
                tokens: promptTokens(usage) + usage.output,
                thinkingTokens,
                speed,
                webSearches,
                costUsd,
            });
        }
        this.count(pending, model);
        if (!subagent) this.afterMainRequest(pending.sample);
        this.changed();
    }

    /** Moves a request's figures into the totals, replacing what an earlier copy of it counted. */
    private count(pending: Pending, model: string) {
        const { sample, subagent } = pending;
        const models = subagent ? this.subModels : this.models;
        const totals = models.get(model) ?? { model, requests: 0, usage: emptyUsage(), thinkingTokens: 0, webSearches: 0, costUsd: 0 };
        models.set(model, totals);
        const usage = subagent ? this.subUsage : this.mainUsage;
        const before = pending.counted;
        if (before) {
            addUsage(usage, negate(before.usage));
            addUsage(totals.usage, negate(before.usage));
            totals.thinkingTokens -= before.thinking;
            totals.webSearches -= before.webSearches;
            this.thinking -= before.thinking;
            this.webSearches -= before.webSearches;
            if (before.costUsd !== undefined) {
                if (subagent) this.subCost -= before.costUsd;
                else this.mainCost -= before.costUsd;
                if (totals.costUsd !== undefined) totals.costUsd -= before.costUsd;
            }
        } else {
            totals.requests += 1;
        }
        addUsage(usage, sample.usage);
        addUsage(totals.usage, sample.usage);
        totals.thinkingTokens += sample.thinkingTokens;
        totals.webSearches += sample.webSearches;
        this.thinking += sample.thinkingTokens;
        this.webSearches += sample.webSearches;
        if (sample.costUsd === undefined) {
            totals.costUsd = undefined;
            this.unpriced.add(model);
        } else {
            if (subagent) this.subCost += sample.costUsd;
            else this.mainCost += sample.costUsd;
            if (totals.costUsd !== undefined) totals.costUsd += sample.costUsd;
        }
        pending.counted = { usage: { ...sample.usage }, costUsd: sample.costUsd, thinking: sample.thinkingTokens, webSearches: sample.webSearches };
        if (sample.usage.cacheWrite1h > 0) this.wrote1h = true;
    }

    private afterMainRequest(sample: RequestSample) {
        const index = this.main.indexOf(sample);
        // Running totals from this request on (usually it is the last one).
        for (let i = index; i < this.main.length; i += 1) {
            const current = this.main[i]!;
            const previous = this.main[i - 1];
            current.total = {
                requests: i + 1,
                usage: addUsage({ ...(previous?.total.usage ?? emptyUsage()) }, current.usage),
                costUsd: (previous?.total.costUsd ?? 0) + (current.costUsd ?? 0),
            };
        }
        this.peak = Math.max(this.peak, sample.context);
        // A miss: read less than half of what the previous request sent.
        const previous = this.main[index - 1];
        this.misses.delete(sample.id);
        if (previous && previous.context > 0 && sample.usage.cacheRead < MISS_SHARE * previous.context && sample.context > 0) {
            this.misses.set(sample.id, { ts: sample.ts, context: sample.context, read: sample.usage.cacheRead });
        }
    }

    // --- events (prompts, tools, turns) ----------------------------------------

    private events(change: { added: readonly TranscriptEvent[]; updated: readonly TranscriptEvent[] }) {
        let any = false;
        for (const event of change.added) {
            if (this.seenEvents.has(event)) continue;
            this.seenEvents.add(event);
            any = true;
            switch (event.type) {
                case 'prompt':
                    this.prompts += 1;
                    this.turn += 1;
                    break;
                case 'interrupt':
                    this.interruptions += 1;
                    break;
                case 'error':
                    this.apiErrors += 1;
                    break;
                case 'turn-end':
                    this.turnEnds.push({ turn: this.turn, ts: event.ts, durationMs: event.durationMs });
                    break;
                case 'tool': {
                    this.toolCalls += 1;
                    this.toolTurn.set(event.toolUseId, this.turn);
                    const tool = this.tools.get(event.name) ?? { name: event.name, calls: 0, errors: 0 };
                    tool.calls += 1;
                    this.tools.set(event.name, tool);
                    if (event.result?.isError) this.toolError(event.name);
                    break;
                }
            }
        }
        for (const event of change.updated) {
            any = true;
            if (event.type === 'tool' && event.result?.isError) this.toolError(event.name);
            if (event.type === 'turn-end') {
                const end = this.turnEnds.find((item) => item.ts === event.ts);
                if (end) end.durationMs = event.durationMs;
            }
        }
        if (any) this.changed();
    }

    private toolError(name: string) {
        this.toolErrors += 1;
        const tool = this.tools.get(name);
        if (tool) tool.errors += 1;
    }

    // --- reading the figures ---------------------------------------------------

    private windowFor(model: string | undefined): number | undefined {
        if (!model) return undefined;
        // Yours first, then what Claude Code reported for the session, then the table.
        return this.options.contextWindows?.[model] ?? this.reportedWindows.get(model) ?? contextWindowOf(model);
    }

    /** The figures now (computed once per change). */
    snapshot(): ConversationStats {
        if (this.cached?.version === this.version) return this.cached.stats;
        const last = this.main.at(-1);
        const window = this.windowFor(last?.model);
        const prompted = promptTokens(this.mainUsage);
        const requestsUsd = this.mainCost + this.subCost;
        // Stream-json's per-request output counts are partial: once its result is in, its totals are the better figure.
        const reportedBasis = this.format === 'stream' && this.reported?.source === 'result' && this.reported.computedUsd !== undefined;
        const usd = reportedBasis ? this.reported!.computedUsd! : requestsUsd;
        const stats: ConversationStats = {
            format: this.format,
            session: { ...this.parser.meta, models: [...new Set([...this.models.keys(), ...this.subModels.keys()])] },
            time: {
                start: this.firstTs,
                end: this.lastTs,
                wallClockMs: this.firstTs !== undefined && this.lastTs !== undefined ? this.lastTs - this.firstTs : 0,
                activeMs: this.turnStats().reduce((sum, turn) => sum + turn.durationMs, 0),
            },
            counts: {
                prompts: this.prompts,
                turns: this.turnEnds.length,
                requests: this.main.length,
                subagentRequests: this.subRequests,
                interruptions: this.interruptions,
                apiErrors: this.apiErrors,
            },
            tokens: {
                outputComplete: this.format !== 'stream',
                main: { ...this.mainUsage },
                subagents: { ...this.subUsage },
                thinking: this.thinking,
                webSearches: this.webSearches,
            },
            cost: {
                usd,
                basis: reportedBasis ? 'reported' : 'requests',
                requestsUsd,
                mainUsd: this.mainCost,
                subagentUsd: this.subCost,
                complete: this.unpriced.size === 0,
                unpricedModels: [...this.unpriced],
                byModel: [...this.mergedModels().values()].sort((a, b) => (b.costUsd ?? 0) - (a.costUsd ?? 0)),
                ...(this.options.windowK ? { fiveHourWindowPercent: usd / this.options.windowK } : {}),
            },
            context: {
                current: last?.context ?? 0,
                tokens: last?.tokens ?? 0,
                peak: this.peak,
                window,
                percent: window && last ? (last.context / window) * 100 : undefined,
                model: last?.model,
                compactions: [...this.compactions],
            },
            cache: {
                hitRate: prompted > 0 ? this.mainUsage.cacheRead / prompted : 0,
                misses: [...this.misses.values()],
                warmUntil: last ? last.ts + (this.wrote1h ? WARM_1H : WARM_5M) : undefined,
            },
            tools: {
                calls: this.toolCalls,
                errors: this.toolErrors,
                byName: [...this.tools.values()].sort((a, b) => b.calls - a.calls || a.name.localeCompare(b.name)),
            },
            turns: this.turnStats(),
            requests: this.main,
            rateLimits: this.rateLimits,
            reported: this.reported,
            ...(this.skipped ? { skipped: this.skipped } : {}),
        };
        this.cached = { version: this.version, stats };
        return stats;
    }

    /** Main and sub-agent totals per model, together. */
    private mergedModels(): Map<string, ModelTotals> {
        const merged = new Map<string, ModelTotals>();
        for (const source of [this.models, this.subModels]) {
            for (const totals of source.values()) {
                const into = merged.get(totals.model) ?? {
                    model: totals.model,
                    requests: 0,
                    usage: emptyUsage(),
                    thinkingTokens: 0,
                    webSearches: 0,
                    costUsd: 0,
                };
                into.requests += totals.requests;
                addUsage(into.usage, totals.usage);
                into.thinkingTokens += totals.thinkingTokens;
                into.webSearches += totals.webSearches;
                into.costUsd = into.costUsd === undefined || totals.costUsd === undefined ? undefined : into.costUsd + totals.costUsd;
                merged.set(totals.model, into);
            }
        }
        return merged;
    }

    private turnStats(): TurnStats[] {
        const turns = new Map<number, TurnStats>();
        for (const sample of this.main) {
            const turn = turns.get(sample.turn) ?? {
                index: sample.turn,
                startTs: sample.ts,
                endTs: sample.ts,
                durationMs: 0,
                requests: 0,
                usage: emptyUsage(),
                costUsd: 0,
                contextStart: sample.context,
                contextEnd: sample.context,
                toolCalls: 0,
            };
            turn.endTs = sample.ts;
            turn.requests += 1;
            addUsage(turn.usage, sample.usage);
            turn.costUsd += sample.costUsd ?? 0;
            turn.contextEnd = sample.context;
            turns.set(sample.turn, turn);
        }
        for (const index of this.toolTurn.values()) {
            const turn = turns.get(index);
            if (turn) turn.toolCalls += 1;
        }
        for (const end of this.turnEnds) {
            const turn = turns.get(end.turn);
            if (!turn) continue;
            turn.durationMs = end.durationMs ?? Math.max(0, end.ts - turn.startTs);
            turn.endTs = Math.max(turn.endTs, end.ts);
        }
        for (const turn of turns.values()) if (!turn.durationMs) turn.durationMs = turn.endTs - turn.startTs;
        return [...turns.values()].sort((a, b) => a.index - b.index);
    }

    /** The figures as of `ts` (ms since the epoch): the last request at or before it. */
    at(ts: number): StatsPoint {
        let low = 0;
        let high = this.main.length - 1;
        let found = -1;
        while (low <= high) {
            const middle = (low + high) >> 1;
            if (this.main[middle]!.ts <= ts) {
                found = middle;
                low = middle + 1;
            } else high = middle - 1;
        }
        const sample = found >= 0 ? this.main[found] : undefined;
        const window = this.windowFor(sample?.model ?? this.main[0]?.model);
        const context = sample?.context ?? 0;
        return {
            ts,
            turn: sample?.turn ?? 0,
            requests: sample?.total.requests ?? 0,
            context,
            tokens: sample?.tokens ?? 0,
            window,
            percent: window ? (context / window) * 100 : undefined,
            usage: { ...(sample?.total.usage ?? emptyUsage()) },
            costUsd: sample?.total.costUsd ?? 0,
        };
    }
}

const negate = (usage: TokenUsage): TokenUsage => ({
    input: -usage.input,
    cacheRead: -usage.cacheRead,
    cacheWrite5m: -usage.cacheWrite5m,
    cacheWrite1h: -usage.cacheWrite1h,
    output: -usage.output,
});

/** **A whole conversation's figures**, from its JSONL text. */
export const computeStats = (jsonl: string, options?: StatsOptions): ConversationStats => {
    const tracker = new StatsTracker(options);
    tracker.write(jsonl);
    tracker.end();
    return tracker.snapshot();
};
