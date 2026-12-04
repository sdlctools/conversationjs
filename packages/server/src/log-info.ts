import { TranscriptParser, type RawRecord, type SessionState } from '@conversationjs/core';
import { readSlice } from './claude-home';

/*
  What a session's log says about it, without reading all of it: its title
  and working directory, and whether a turn is open — read from its head and
  its tail with the core parser.

  A turn opens with a prompt (or the agent's first output) and ends with
  Claude Code's `system/turn_duration` record (older logs: an interruption,
  a slash command, or an `end_turn` message followed by anything else; the
  parser handles them all). From that and the file's times, `stateOf`
  decides: working, waiting, or idle.
*/

export interface LogInfo {
    title?: string;
    cwd?: string;
    /** From the records' `entrypoint`: `sdk-*` is headless (`claude -p`, the SDK), anything else interactive. */
    kind?: 'interactive' | 'headless';
    /** A turn is open: the agent is working (or was, when it stopped writing). */
    turnOpen: boolean;
    /** When the record that decided `turnOpen` was written (ms since the epoch), if the tail had one. */
    decidedAt?: number;
}

export interface StateLimits {
    /** An open turn quiet for longer than this is no longer `working` (a crash, a killed process). Default 30 minutes. */
    stallMs: number;
    /** A finished turn counts as `waiting` for the user this long after the log was last written. Default 2 hours. */
    recentMs: number;
}

export const DEFAULT_LIMITS: StateLimits = { stallMs: 30 * 60_000, recentMs: 2 * 60 * 60_000 };

const HEAD_BYTES = 64 * 1024;
const TAIL_BYTES = 256 * 1024;

/** Whole lines of a slice: a slice that doesn't start at the file's start drops its first (partial) line. */
const wholeLines = (buffer: Buffer, atStart: boolean): string[] => {
    const lines = buffer.toString('utf8').split('\n');
    if (!atStart) lines.shift();
    return lines;
};

const records = (lines: readonly string[]): RawRecord[] => {
    const out: RawRecord[] = [];
    for (const line of lines) {
        if (!line.trim()) continue;
        try {
            const record = JSON.parse(line) as unknown;
            if (record && typeof record === 'object' && !Array.isArray(record)) out.push(record as RawRecord);
        } catch {
            // a line still being written
        }
    }
    return out;
};

/** Reads a log's head and tail and says what they show. */
export const readLogInfo = async (path: string, size: number): Promise<LogInfo> => {
    const head = await readSlice(path, 0, Math.min(size, HEAD_BYTES));
    const tailStart = Math.max(0, size - TAIL_BYTES);
    const tail = tailStart > 0 ? await readSlice(path, tailStart, size - tailStart) : head;

    let cwd: string | undefined;
    let entrypoint: string | undefined;
    let aiTitle: string | undefined;
    let customTitle: string | undefined;
    for (const record of records([...wholeLines(head, true), ...(tailStart > 0 ? wholeLines(tail, false) : [])])) {
        if (typeof record.cwd === 'string') cwd ??= record.cwd;
        if (typeof record.entrypoint === 'string') entrypoint = record.entrypoint;
        if (record.type === 'custom-title' && typeof record.customTitle === 'string') customTitle = record.customTitle;
        if (record.type === 'ai-title' && typeof record.aiTitle === 'string') aiTitle = record.aiTitle;
    }

    // The turn's state, from the tail: the last event that opens or closes one decides.
    const parser = new TranscriptParser();
    parser.addRecords(records(wholeLines(tail, tailStart === 0)));
    let turnOpen = false;
    let decidedAt: number | undefined;
    for (let index = parser.events.length - 1; index >= 0; index -= 1) {
        const event = parser.events[index]!;
        if (event.type === 'turn-end' || event.type === 'interrupt' || event.type === 'command' || event.type === 'compact') {
            turnOpen = false;
            decidedAt = event.ts;
            break;
        }
        if (event.type === 'prompt' || event.type === 'text' || event.type === 'thinking' || event.type === 'tool' || event.type === 'error') {
            turnOpen = true;
            decidedAt = event.ts;
            break;
        }
    }
    const kind = entrypoint === undefined ? undefined : entrypoint.startsWith('sdk') ? 'headless' : 'interactive';
    return { title: customTitle ?? aiTitle, cwd, kind, turnOpen, decidedAt: decidedAt || undefined };
};

/** The session's state from what its log says and when it was last written. */
export const stateOf = (info: LogInfo, mtime: number, now: number, limits: StateLimits = DEFAULT_LIMITS): SessionState => {
    const quiet = now - mtime;
    if (info.turnOpen) return quiet < limits.stallMs ? 'working' : 'idle';
    // A headless run whose turn ended is finished: nobody is going to answer it.
    if (info.kind === 'headless') return 'idle';
    return quiet < limits.recentMs ? 'waiting' : 'idle';
};
