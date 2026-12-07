import { TranscriptParser } from './parser';
import { charCount, hashString, markdownLines, plainLines, revealLines, truncate } from './text';
import { BUILTIN_TOOLS, DEFAULT_LIMITS, moreLine, presentTool, toolContext, type Limits, type ToolPresenters } from './tools';
import type { Skipped } from './protocol';
import type { TranscriptSource } from './sources';
import { StatsTracker, type StatsOptions } from './stats';
import type { AgentRef, Frame, Line, RawRecord, SessionMeta, Status, ToolEvent, TranscriptEvent } from './types';

/*
  The player: a session's events played back on a clock, as a terminal
  shows them — the prompt typed, a spinner while the agent works, its words
  streamed, each tool call blinking until its result is in.

  Events become *phases*, each with a length in ms. `advance(dt)` moves a
  cursor through them; finished phases *commit* their lines to the
  transcript, which only grows. Phases are appended as records arrive, so
  the same player replays a finished log or follows one still being
  written:

  - a tool call whose result has not been logged yet *blocks*: it blinks
    until the result arrives (or the log ends);
  - when the cursor is ahead of the log, the player waits, spinner going;
  - when the log runs ahead of the cursor (a burst of records, or a long
    history), playback speeds up so it never falls more than `maxLag`
    behind;
  - records marked as history can be shown at once instead of replayed.

  Blinking, the spinner glyph and the waiting counter run on wall time, so
  they look the same at any playback speed.
*/

export interface Timing {
    /** Before the first prompt is typed. */
    startHold: number;
    /** Per character typed into the prompt, and the most a prompt may take. */
    typeChar: number;
    typeMax: number;
    /** From Enter to the agent's first output. */
    think: number;
    /** Per character of streamed text, and the most a block may take. */
    streamChar: number;
    streamMax: number;
    /** The least a tool call blinks. */
    toolRun: number;
    /** After each block. */
    settle: number;
    /** After a turn ends, before the next prompt. */
    turnHold: number;
    /** After the last turn of a finished log, before it loops. */
    endHold: number;
    /** One spinner glyph; one blink. */
    glyph: number;
    blink: number;
}

export const DEFAULT_TIMING: Timing = {
    startHold: 900,
    typeChar: 38,
    typeMax: 2400,
    think: 1100,
    streamChar: 12,
    streamMax: 3000,
    toolRun: 1300,
    settle: 450,
    turnHold: 1800,
    endHold: 5000,
    glyph: 120,
    blink: 400,
};

/** The spinner's glyphs (Claude Code's), played forward then back. */
export const SPINNER_GLYPHS = ['·', '✢', '✳', '∗', '✻', '✽'] as const;
const SPINNER_CYCLE = [...SPINNER_GLYPHS, ...[...SPINNER_GLYPHS].reverse()];

export const WORKING_VERBS = [
    'Accomplishing',
    'Baking',
    'Brewing',
    'Calculating',
    'Cerebrating',
    'Churning',
    'Clauding',
    'Coalescing',
    'Cogitating',
    'Combobulating',
    'Computing',
    'Concocting',
    'Considering',
    'Contemplating',
    'Cooking',
    'Crafting',
    'Creating',
    'Crunching',
    'Deliberating',
    'Determining',
    'Doing',
    'Effecting',
    'Finagling',
    'Forging',
    'Forming',
    'Generating',
    'Hatching',
    'Herding',
    'Honking',
    'Hustling',
    'Ideating',
    'Imagining',
    'Incubating',
    'Inferring',
    'Manifesting',
    'Marinating',
    'Moseying',
    'Mulling',
    'Mustering',
    'Musing',
    'Noodling',
    'Percolating',
    'Pondering',
    'Processing',
    'Puttering',
    'Reticulating',
    'Ruminating',
    'Schlepping',
    'Shucking',
    'Simmering',
    'Smooshing',
    'Spinning',
    'Stewing',
    'Synthesizing',
    'Thinking',
    'Transmuting',
    'Vibing',
    'Working',
] as const;

export const DONE_VERBS = ['Baked', 'Brewed', 'Churned', 'Cogitated', 'Cooked', 'Crunched', 'Sautéed', 'Worked'] as const;

export type HistoryMode = 'animate' | 'instant' | number;

/** What the player does when an option isn't given (read by the code generator, which writes only what differs). */
export const PLAYER_DEFAULTS = {
    speed: 1,
    loop: false,
    history: 'animate' as HistoryMode,
    maxLag: 15_000,
    showThinking: false,
} as const;

export interface PlayerOptions {
    timing?: Partial<Timing>;
    limits?: Partial<Limits>;
    /** Presenters for tools, merged over the built-in ones (by tool name). */
    tools?: ToolPresenters;
    /** Playback speed; 2 plays twice as fast. */
    speed?: number;
    /** Play a finished log again after `endHold`. */
    loop?: boolean;
    /**
     * Records written as history (a log's contents when it was first opened):
     * `'animate'` plays them like the rest, `'instant'` shows them at once,
     * a number animates only that many of the last turns.
     */
    history?: HistoryMode;
    /** While following a live log, never fall more than this many ms behind; 0 to never speed up. */
    maxLag?: number;
    /** Show the assistant's thinking (when the log has its text). */
    showThinking?: boolean;
    verbs?: readonly string[];
    doneVerbs?: readonly string[];
    /**
     * Keep the conversation's figures (tokens, cost, context) as it is read:
     * `player.stats`, and `player.stats.at(player.playbackTs)` for the moment
     * on screen.
     */
    stats?: boolean | StatsOptions;
}

type PhaseKind = 'hold' | 'type' | 'think' | 'stream' | 'run' | 'settle' | 'commit' | 'mark' | 'rest' | 'end';

interface Phase {
    kind: PhaseKind;
    ms: number;
    event?: TranscriptEvent;
    /** `stream`: the lines being revealed, and how many characters they hold. */
    lines?: Line[];
    chars?: number;
    /** When this phase's event happened, and when the next one did — for the counter. */
    ts?: number;
    nextTs?: number;
    /** Where this phase sits within its event's phases (ms offset, and their total) — the counter interpolates across the whole event. */
    spanStart?: number;
    spanMs?: number;
}

interface Turn {
    startTs: number;
    verb: string;
    doneVerb: string;
    tokens: number;
    /** How it ended: a `turn-end` (shows "Churned for…") or anything else (shows nothing). */
    end?: Extract<TranscriptEvent, { type: 'turn-end' }> | 'quiet';
}

export type PlayerListener = () => void;

/** A line the replay settles, and where (`Player.settledLines`). */
export interface SettledLine {
    line: Line;
    /** Its index in `frame.committed`. */
    index: number;
    /** The playback position (ms) at which it's committed: `seek(at)` shows it. */
    at: number;
}

export class Player {
    readonly parser = new TranscriptParser();
    /** The conversation's figures, when the `stats` option is on. */
    readonly stats: StatsTracker | undefined;
    readonly options: Required<Omit<PlayerOptions, 'timing' | 'limits' | 'tools'>> & { timing: Timing; limits: Limits; tools: ToolPresenters };

    private phases: Phase[] = [];
    private index = 0;
    private into = 0;
    private wall = 0;
    /** Wall time when the cursor last caught up with the log (for the counter while waiting). */
    private waitingSince: number | undefined;
    /** Wall time when the newest event was read — a live log's "now" is its time plus what has passed since. */
    private receivedAt = 0;
    private committed: Line[] = [];
    private turn: Turn | undefined;
    /** Claude Code's counter as of the last message committed. */
    private tokens: number | undefined;
    private ended = false;
    private historyBuffer: TranscriptEvent[] = [];
    private listeners = new Set<PlayerListener>();

    constructor(options: PlayerOptions = {}) {
        this.stats = options.stats ? new StatsTracker(options.stats === true ? {} : options.stats) : undefined;
        this.options = {
            stats: options.stats ?? false,
            speed: options.speed ?? PLAYER_DEFAULTS.speed,
            loop: options.loop ?? PLAYER_DEFAULTS.loop,
            history: options.history ?? PLAYER_DEFAULTS.history,
            maxLag: options.maxLag ?? PLAYER_DEFAULTS.maxLag,
            showThinking: options.showThinking ?? PLAYER_DEFAULTS.showThinking,
            verbs: options.verbs ?? WORKING_VERBS,
            doneVerbs: options.doneVerbs ?? DONE_VERBS,
            timing: { ...DEFAULT_TIMING, ...options.timing },
            limits: { ...DEFAULT_LIMITS, ...options.limits },
            tools: { ...BUILTIN_TOOLS, ...options.tools },
        };
    }

    // -----------------------------------------------------------------------
    // Data in
    // -----------------------------------------------------------------------

    /** Feed raw JSONL text (any chunking). `history: true` marks what was already in the log when it was opened. */
    write(chunk: string, options: { history?: boolean; agent?: AgentRef } = {}): void {
        this.stats?.write(chunk, { agent: options.agent });
        this.take(this.parser.write(chunk, { agent: options.agent }).added, options.history === true);
    }

    /** Feed records already parsed. */
    addRecords(records: readonly RawRecord[], options: { history?: boolean } = {}): void {
        this.stats?.addRecords(records);
        this.take(this.parser.addRecords(records).added, options.history === true);
    }

    /** The history has all been written: what follows is new. */
    historyEnd(): void {
        this.flushHistory();
        this.notify();
    }

    /** The log is complete: nothing blocks any more, and the end is played. */
    end(): void {
        if (this.ended) return;
        this.stats?.end();
        this.take(this.parser.end().added, false);
        this.ended = true;
        this.phases.push({ kind: 'end', ms: this.options.timing.endHold });
        this.notify();
    }

    /** What went wrong reading the source, if anything. */
    error: unknown = undefined;

    /** The source's history started after this much of the log (e.g. `from: { turns: -1 }`): what the replay doesn't show. */
    skipped: Skipped | undefined;

    /** Start reading `source` into this player; the function returned stops it. */
    connect(source: TranscriptSource): () => void {
        return source.start({
            write: (chunk, options) => this.write(chunk, options),
            records: (records, options) => this.addRecords(records, options),
            historyEnd: () => this.historyEnd(),
            end: () => this.end(),
            error: (error) => {
                this.error = error;
                this.notify();
            },
            info: (info) => {
                if (!info.skipped) return;
                this.skipped = info.skipped;
                this.stats?.skip(info.skipped);
                this.notify();
            },
        });
    }

    get isEnded(): boolean {
        return this.ended;
    }

    get meta(): SessionMeta {
        return this.parser.meta;
    }

    get events(): readonly TranscriptEvent[] {
        return this.parser.events;
    }

    /** Called when the log changes (records read, the history done, the end, an error) — not on seeks or clock ticks. */
    subscribe(listener: PlayerListener): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private notify() {
        for (const listener of this.listeners) listener();
    }

    private take(events: readonly TranscriptEvent[], history: boolean) {
        if (events.length) this.receivedAt = this.wall;
        if (history && this.options.history !== 'animate') {
            this.historyBuffer.push(...events);
        } else {
            this.flushHistory();
            this.build(events, false);
        }
        if (events.length) this.notify();
    }

    private flushHistory() {
        if (!this.historyBuffer.length) return;
        const events = this.historyBuffer;
        this.historyBuffer = [];
        const mode = this.options.history;
        let animateFrom = events.length;
        if (typeof mode === 'number' && mode > 0) {
            let prompts = 0;
            for (let index = events.length - 1; index >= 0; index -= 1) {
                if (events[index]!.type === 'prompt' && ++prompts === mode) {
                    animateFrom = index;
                    break;
                }
            }
            if (prompts < mode) animateFrom = 0;
        }
        this.build(events.slice(0, animateFrom), true);
        this.build(events.slice(animateFrom), false);
    }

    // -----------------------------------------------------------------------
    // Events → phases
    // -----------------------------------------------------------------------

    private hidden(event: TranscriptEvent): boolean {
        if (event.type === 'thinking') return !this.options.showThinking;
        if (event.type === 'tool') return this.options.tools[event.name]?.hidden === true;
        return false;
    }

    private build(events: readonly TranscriptEvent[], instant: boolean) {
        const t = this.options.timing;
        const out: Phase[] = [];
        if (this.phases.length === 0 && events.length && !instant) out.push({ kind: 'hold', ms: t.startHold });
        for (const event of events) {
            const ts = event.ts;
            const first = out.length;
            const add = (kind: PhaseKind, ms: number, extra: Partial<Phase> = {}) => out.push({ kind, ms: instant ? 0 : ms, event, ts, ...extra });
            this.eventPhases(event, instant, add);
            // Typing happens before the turn starts; the counter runs over the rest.
            let offset = 0;
            const span = out.slice(first).filter((phase) => phase.kind !== 'type');
            const total = span.reduce((sum, phase) => sum + phase.ms, 0);
            for (const phase of span) {
                phase.spanStart = offset;
                phase.spanMs = total;
                offset += phase.ms;
            }
        }
        // Give each phase the time of the next event, for the counter's interpolation.
        const all = this.phases;
        const firstNew = all.length;
        all.push(...out);
        let nextTs: number | undefined;
        for (let index = all.length - 1; index >= 0; index -= 1) {
            const phase = all[index]!;
            if (index < firstNew && phase.nextTs !== undefined) break;
            phase.nextTs = nextTs;
            if (phase.ts !== undefined && phase.event !== all[index - 1]?.event) nextTs = phase.ts;
        }
    }

    private eventPhases(event: TranscriptEvent, instant: boolean, add: (kind: PhaseKind, ms: number, extra?: Partial<Phase>) => void) {
        const t = this.options.timing;
        if (this.hidden(event)) {
            add('mark', 0);
            return;
        }
        switch (event.type) {
            case 'prompt': {
                const chars = this.promptInput(event).length;
                add('type', Math.min(chars * t.typeChar, t.typeMax));
                if (!instant) add('think', t.think);
                break;
            }
            case 'text':
            case 'thinking': {
                const lines = markdownLines(event.text, event.type === 'text' ? 'text' : 'thinking');
                const chars = charCount(lines);
                add('stream', Math.min(chars * t.streamChar, t.streamMax), { lines, chars });
                if (!instant) add('settle', t.settle);
                break;
            }
            case 'tool':
                add('run', t.toolRun);
                if (!instant) add('settle', t.settle);
                break;
            case 'turn-end':
                add('commit', 0);
                if (!instant) add('rest', t.turnHold);
                break;
            default:
                add('commit', 0);
                if (!instant) add('settle', t.settle);
        }
    }

    // -----------------------------------------------------------------------
    // The clock
    // -----------------------------------------------------------------------

    private blocked(phase: Phase): boolean {
        return phase.kind === 'run' && !this.ended && (phase.event as ToolEvent).result === undefined;
    }

    /** How far the cursor is behind the log, in ms of playback (capped scan). */
    private lag(): number {
        let lag = -this.into;
        for (let index = this.index; index < this.phases.length && index < this.index + 4000; index += 1) {
            const phase = this.phases[index]!;
            if (this.blocked(phase)) break;
            lag += phase.ms;
        }
        return Math.max(0, lag);
    }

    /** Move the clock on by `dt` ms of wall time. */
    advance(dt: number): void {
        if (!(dt > 0)) return;
        this.wall += dt;
        let rate = this.options.speed;
        const { maxLag } = this.options;
        if (!this.ended && maxLag > 0) {
            const lag = this.lag();
            if (lag > maxLag) rate *= lag / maxLag;
        }
        this.step(dt * rate);
    }

    private step(ms: number) {
        let left = ms;
        while (this.index < this.phases.length) {
            const phase = this.phases[this.index]!;
            const remaining = phase.ms - this.into;
            if (this.blocked(phase)) {
                this.into = Math.min(phase.ms, this.into + left);
                if (this.into >= phase.ms) this.waitingSince ??= this.wall;
                else this.waitingSince = undefined;
                return;
            }
            if (left < remaining) {
                this.into += left;
                this.waitingSince = undefined;
                return;
            }
            left -= Math.max(0, remaining);
            this.commit(phase);
            this.index += 1;
            this.into = 0;
            if (phase.kind === 'end') {
                if (this.options.loop && this.duration > 0) {
                    this.reset();
                    continue;
                }
                this.index -= 1;
                this.into = phase.ms;
                return;
            }
        }
        // Caught up with the log: wait for more.
        this.waitingSince ??= this.wall;
    }

    private reset() {
        this.index = 0;
        this.into = 0;
        this.committed = [];
        this.turn = undefined;
        this.tokens = undefined;
        this.waitingSince = undefined;
    }

    /** Back to the start (keeping what has been read). */
    restart(): void {
        this.reset();
    }

    /** Jump to `ms` of playback from the start. */
    seek(ms: number): void {
        this.reset();
        const wall = this.wall;
        this.step(Math.max(0, ms));
        this.wall = wall;
    }

    /**
     * Where a record of the log shows, in ms of playback from the start (`seek` takes it): the start of the event it
     * made, or for a tool's result, of the tool's call. Undefined when it shows nothing (harness records, a
     * sub-agent's).
     */
    positionOf(record: RawRecord): number | undefined {
        const content = record.message?.content;
        const result = Array.isArray(content) ? content.find((block) => block.type === 'tool_result') : undefined;
        const event = result
            ? this.parser.events.find((item) => item.type === 'tool' && item.toolUseId === result.tool_use_id)
            : record.uuid
              ? this.parser.events.find((item) => item.id === record.uuid || item.id.startsWith(`${record.uuid}:`))
              : undefined;
        if (!event) return undefined;
        let ms = 0;
        for (const phase of this.phases) {
            if (phase.event === event) return ms;
            ms += phase.ms;
        }
        return undefined;
    }

    /** Where the cursor is, in ms of playback from the start. */
    get position(): number {
        let ms = this.into;
        for (let index = 0; index < this.index && index < this.phases.length; index += 1) ms += this.phases[index]!.ms;
        return ms;
    }

    /** The whole playback's length so far (final once the log has ended). */
    get duration(): number {
        return this.phases.reduce((sum, phase) => sum + phase.ms, 0);
    }

    /**
     * The moment of the conversation on screen, ms since the epoch: the time
     * of the event being played (undefined before the first). Pair it with
     * `stats.at()` to show the figures as they were then.
     */
    get playbackTs(): number | undefined {
        for (let index = Math.min(this.index, this.phases.length - 1); index >= 0; index -= 1) {
            const ts = this.phases[index]!.ts;
            if (ts !== undefined && (index < this.index || this.into > 0 || this.phases[index]!.ms === 0)) return ts;
        }
        return undefined;
    }

    /** A finished log has played to its end (and is resting there, or about to loop). */
    get isFinished(): boolean {
        return this.phases[this.index]?.kind === 'end';
    }

    /** The cursor has caught up with everything read so far and is waiting for more. */
    get isWaiting(): boolean {
        return !this.ended && this.waitingSince !== undefined;
    }

    setSpeed(speed: number): void {
        this.options.speed = speed;
    }

    // -----------------------------------------------------------------------
    // Committing lines
    // -----------------------------------------------------------------------

    private ctx() {
        return toolContext(this.parser.meta.cwd, this.options.limits, this.options.tools);
    }

    private promptInput(event: Extract<TranscriptEvent, { type: 'prompt' }>): string {
        const lines = event.text.split('\n');
        const shown = lines.slice(0, this.options.limits.promptLines).join('\n');
        const images = Array.from({ length: event.images }, (_, index) => `[Image #${index + 1}]`).join(' ');
        return [shown, images].filter(Boolean).join(' ');
    }

    private promptLines(event: Extract<TranscriptEvent, { type: 'prompt' }>): Line[] {
        const lines = plainLines(this.promptInput(event), 'prompt');
        const hidden = event.text.split('\n').length - this.options.limits.promptLines;
        if (hidden > 0) lines.push({ ...moreLine(hidden), kind: 'prompt', first: false });
        return lines;
    }

    /** A turn's verbs are picked from its first event's id: the same on every replay. */
    private makeTurn(event: TranscriptEvent): Turn {
        const seed = hashString(event.id);
        const { verbs, doneVerbs } = this.options;
        return {
            startTs: event.ts,
            verb: verbs[seed % verbs.length] ?? 'Working',
            doneVerb: doneVerbs[(seed >>> 8) % doneVerbs.length] ?? 'Worked',
            tokens: 0,
        };
    }

    private startTurn(event: TranscriptEvent) {
        this.turn = this.makeTurn(event);
    }

    private ensureTurn(event: TranscriptEvent) {
        if (!this.turn || this.turn.end) this.startTurn(event);
    }

    private addTokens(event: TranscriptEvent) {
        if ('outputTokens' in event && event.outputTokens && this.turn) this.turn.tokens += event.outputTokens;
    }

    /**
     * The lines a phase settles when it's committed, without the blank line after them; undefined when it settles
     * none. `commit()` and `settledLines()` both read it, so what search finds is what the replay shows.
     */
    private phaseLines(phase: Phase): readonly Line[] | undefined {
        const event = phase.event;
        if (!event) return undefined;
        switch (phase.kind) {
            case 'type':
                return event.type === 'prompt' ? this.promptLines(event) : undefined;
            case 'stream':
                return phase.lines ?? [];
            case 'run':
                return event.type === 'tool' ? presentTool(event, this.options.tools, this.ctx(), false) : undefined;
            case 'commit':
                return this.eventLines(event);
            default:
                return undefined;
        }
    }

    /** What a `commit` phase's event settles: an interruption, a slash command and its output, a compaction, an error. */
    private eventLines(event: TranscriptEvent): Line[] | undefined {
        switch (event.type) {
            case 'interrupt':
                return [{ kind: 'result', first: true, error: true, spans: [{ text: 'Interrupted · What should Claude do instead?' }] }];
            case 'command': {
                const label =
                    event.name === '!' ? `! ${event.args}` : `${event.name.startsWith('/') ? '' : '/'}${event.name}${event.args ? ` ${event.args}` : ''}`;
                const output = event.output ? event.output.split('\n') : [];
                const shown = output.slice(0, this.options.limits.resultLines);
                return [
                    { kind: 'prompt', first: true, spans: [{ text: label }] },
                    ...shown.map((text, index): Line => ({ kind: 'result', first: index === 0, spans: [{ text, style: 'dim' }] })),
                    ...(output.length > shown.length ? [moreLine(output.length - shown.length)] : []),
                ];
            }
            case 'compact':
                return [{ kind: 'notice', first: true, spans: [{ text: '✻ Conversation compacted · ctrl+o for history' }] }];
            case 'error':
                return [{ kind: 'error', first: true, spans: [{ text: truncate(event.text.split('\n')[0] ?? '', 200) }] }];
            default:
                return undefined;
        }
    }

    private commit(phase: Phase) {
        const event = phase.event;
        if (!event) return;
        if ('totalTokens' in event && event.totalTokens !== undefined) this.tokens = event.totalTokens;
        const lines = this.phaseLines(phase);
        if (lines) this.committed.push(...lines, BLANK);
        switch (phase.kind) {
            case 'type':
                if (event.type === 'prompt') this.startTurn(event);
                return;
            case 'mark':
                if (event.type === 'thinking' || event.type === 'tool') {
                    this.ensureTurn(event);
                    this.addTokens(event);
                }
                return;
            case 'stream':
            case 'run':
                this.ensureTurn(event);
                this.addTokens(event);
                return;
            case 'commit':
                this.endTurn(event);
                return;
        }
    }

    /** How a `commit` phase's event ends the turn, if it does. */
    private endTurn(event: TranscriptEvent) {
        switch (event.type) {
            case 'turn-end':
                if (this.turn && !this.turn.end) this.turn.end = event;
                return;
            case 'interrupt':
                if (this.turn) this.turn.end = 'quiet';
                return;
            case 'command':
            case 'compact':
                if (this.turn) this.turn.end ??= 'quiet';
                return;
            case 'error':
                this.ensureTurn(event);
                return;
        }
    }

    // -----------------------------------------------------------------------
    // The settled lines, all of them: what search reads
    // -----------------------------------------------------------------------

    private settled: SettledLine[] = [];
    /** How many phases `settled` has read, and the playback position and committed count after them. */
    private settledPhases = 0;
    private settledMs = 0;
    private settledCount = 0;

    /**
     * Every line the replay settles, as far as the log has been read, in order: each with its index in
     * `frame.committed` and `at`, the playback position at which it's committed (`seek(at)` shows it). Blank lines are
     * left out. It stops before a tool call still waiting for its result: that block's lines aren't final yet. Grows
     * as the log is read (`subscribe`); what it has already given never changes.
     */
    settledLines(): readonly SettledLine[] {
        while (this.settledPhases < this.phases.length) {
            const phase = this.phases[this.settledPhases]!;
            if (phase.kind === 'run' && this.blocked(phase)) break;
            this.settledMs += phase.ms;
            const lines = this.phaseLines(phase);
            if (lines) {
                for (const line of lines) {
                    if (line.kind !== 'blank') this.settled.push({ line, index: this.settledCount, at: this.settledMs });
                    this.settledCount += 1;
                }
                this.settledCount += 1; // the blank line after them
            }
            this.settledPhases += 1;
        }
        return this.settled;
    }

    // -----------------------------------------------------------------------
    // Frames
    // -----------------------------------------------------------------------

    /** What the terminal shows now. */
    frame(): Frame {
        const t = this.options.timing;
        const blinkOn = Math.floor(this.wall / t.blink) % 2 === 0;
        const glyph = SPINNER_CYCLE[Math.floor(this.wall / t.glyph) % SPINNER_CYCLE.length]!;
        const phase = this.phases[this.index];
        const atEnd = phase?.kind === 'end';

        let transient: Line[] = [];
        let input = '';
        let cursor = blinkOn;
        let transientKey = '';
        let turn = this.turn;

        if (phase && !atEnd && this.index < this.phases.length) {
            const event = phase.event;
            if (phase.kind === 'type' && event?.type === 'prompt') {
                const full = this.promptInput(event);
                const count = phase.ms > 0 ? Math.min(full.length, Math.floor((this.into / phase.ms) * full.length) + 1) : full.length;
                input = full.slice(0, count);
                cursor = true;
                transientKey = `t${count}`;
            } else if (phase.kind === 'stream' && phase.lines) {
                const chars = phase.ms > 0 ? Math.min(phase.chars ?? 0, Math.floor((this.into / phase.ms) * (phase.chars ?? 0)) + 1) : (phase.chars ?? 0);
                transient = revealLines(phase.lines, chars);
                transientKey = `s${this.index}:${chars}`;
            } else if (phase.kind === 'run' && event?.type === 'tool') {
                transient = presentTool(event, this.options.tools, this.ctx(), true);
                // A running Agent call changes as its sub-agent works.
                transientKey = `r${this.index}:${event.subagent?.tools.length ?? 0}`;
            }
            // Output with no prompt before it (a turn started by the harness) is already work.
            if ((phase.kind === 'stream' || phase.kind === 'run') && event && (!turn || turn.end)) turn = this.makeTurn(event);
        }

        const status = this.status(turn, phase);
        if (status.kind === 'working') cursor = false;
        if (input) cursor = true;
        const statusKey =
            status.kind === 'working'
                ? `w${status.glyph}${status.verb}${status.seconds}:${status.tokens}`
                : status.kind === 'done'
                  ? `d${status.verb}${status.seconds}`
                  : 'i';
        const blinking = transient.some((line) => line.tool?.state === 'running');
        return {
            committed: this.committed,
            committedCount: this.committed.length,
            transient,
            status,
            input,
            cursor,
            blinkOn,
            tokens: this.tokens,
            key: `${this.committed.length}|${transientKey}|${statusKey}|${input.length}|${cursor ? 1 : 0}|${blinking && blinkOn ? 1 : 0}|${this.tokens ?? ''}`,
        };
    }

    private status(turn: Turn | undefined, phase: Phase | undefined): Status {
        if (!turn) return { kind: 'idle' };
        if (turn.end === 'quiet') return { kind: 'idle' };
        if (turn.end) {
            const ms = turn.end.durationMs ?? turn.end.ts - turn.startTs;
            return { kind: 'done', verb: turn.doneVerb, seconds: Math.max(0, Math.round(ms / 1000)) };
        }
        const t = this.options.timing;
        const glyph = SPINNER_CYCLE[Math.floor(this.wall / t.glyph) % SPINNER_CYCLE.length]!;
        let nowTs: number;
        const atHead = this.index >= this.phases.length || (phase !== undefined && this.blocked(phase));
        if (!this.ended && atHead) {
            // At the head of a live log: count on in real time from the newest thing logged.
            const last = this.parser.events.at(-1)?.ts ?? turn.startTs;
            nowTs = Math.max(last, turn.startTs) + (this.wall - this.receivedAt);
        } else if (phase?.ts !== undefined) {
            const spanMs = phase.spanMs ?? phase.ms;
            const progress = spanMs > 0 ? Math.min(1, ((phase.spanStart ?? 0) + this.into) / spanMs) : 1;
            const next = phase.nextTs ?? phase.ts;
            nowTs = phase.ts + (next - phase.ts) * progress;
        } else {
            nowTs = turn.startTs;
        }
        let tokens = turn.tokens;
        const pending = phase?.event;
        if (pending && 'outputTokens' in pending && pending.outputTokens && this.into > 0 && phase?.kind !== 'settle') tokens += pending.outputTokens;
        return { kind: 'working', glyph, verb: turn.verb, seconds: Math.max(0, Math.floor((nowTs - turn.startTs) / 1000)), tokens };
    }
}

const BLANK: Line = { kind: 'blank', spans: [] };

export const createPlayer = (options?: PlayerOptions): Player => new Player(options);

/** The frame `ms` into playing a whole log — for tests, thumbnails, server rendering. */
export const frameAt = (jsonl: string, ms: number, options?: PlayerOptions): Frame => {
    const player = new Player({ ...options, loop: false });
    player.write(jsonl);
    player.end();
    player.advance(ms);
    return player.frame();
};

/** The finished session, every line settled — what a reader who wants no motion sees. */
export const finalFrame = (jsonl: string, options?: PlayerOptions): Frame => {
    const player = new Player({ ...options, loop: false });
    player.write(jsonl);
    player.end();
    player.advance(player.duration + 1);
    return player.frame();
};
