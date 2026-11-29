import type { AgentRef } from './types';

/*
  Protocol v1: what crosses the wire between @conversationjs/server and the
  browser (docs/design/live-streaming.md). Transport-agnostic: the same
  messages travel over a WebSocket (multiplexed) or Server-Sent Events (one
  session). Messages are JSON objects with a `type`.

  The server sends log lines, not parsed events: parsing stays in this
  package, which the player and the stats already use.
*/

export const PROTOCOL_VERSION = 1;

/** What a session is doing, estimated from its log (the turn's state and the file's times). */
export type SessionState =
    /** A turn is open (a prompt with no end after it) and the log was written within the stall limit. */
    | 'working'
    /** The last turn ended, recently: the agent handed back and waits for the user (interactive sessions). */
    | 'waiting'
    /** Quiet past the limits, a turn left open past the stall limit, or a headless run that finished. */
    | 'idle';

export interface CatalogEntry {
    /** The session's id (its log's file name). Unique across projects. */
    id: string;
    /** Claude Code's project folder name (`-home-me-app`). */
    project: string;
    /** The directory the session ran in, when the log says. */
    cwd?: string;
    /** `interactive` (someone at a terminal) or `headless` (`claude -p`, the SDK), from the log's `entrypoint`. */
    kind?: 'interactive' | 'headless';
    title?: string;
    /** The log's size in bytes, and when it was last written (ms since the epoch). */
    size: number;
    mtime: number;
    state: SessionState;
    /** The time of the record the state was decided from (or the file's mtime). */
    stateSince?: number;
}

/**
 * Where a subscription starts: the whole log, only what comes next, the
 * last N turns (`{ turns: -N }`: from the Nth-last prompt), or where a
 * previous connection stopped.
 */
export type From = 'start' | 'end' | { turns: number } | ResumeToken;

/** What a history left out: the bytes before it, and the turns (prompts) among them, when known. */
export interface Skipped {
    bytes: number;
    turns?: number;
}

/**
 * Where a client stopped: a byte offset (always at a line boundary) in a
 * given generation of the file. A file truncated or replaced gets a new
 * generation, and an old token no longer applies.
 */
export interface ResumeToken {
    offset: number;
    generation: string;
}

export type ServerMessage =
    | { type: 'hello'; protocol: typeof PROTOCOL_VERSION; server: string; capabilities: string[] }
    /** The newest sessions (up to the limit asked), after `watch-catalog`. */
    | { type: 'catalog'; sessions: CatalogEntry[] }
    | { type: 'session-added'; session: CatalogEntry }
    | { type: 'session-changed'; session: CatalogEntry }
    | { type: 'session-removed'; id: string }
    /** Before a subscription's history: where it starts, and what came before it in the log. */
    | { type: 'history-start'; session: string; offset: number; generation: string; skipped: Skipped }
    /** Whole log lines, from `offset - bytes(text)` to `offset`. `history`: they were in the log when the subscription began. */
    | {
          type: 'lines';
          session: string;
          text: string;
          offset: number;
          generation: string;
          history: boolean;
          /** Lines of a sub-agent's log (subscriptions with `subagents`): which one, and its call. Its offsets are its own file's. */
          agent?: AgentRef;
      }
    /** Everything that was in the log at subscription time has been sent; what follows is live. */
    | { type: 'history-end'; session: string; offset: number; generation: string }
    /**
     * The client fell behind (its connection couldn't take the live lines as
     * fast as they came): the subscription ended at `offset`. Subscribe again
     * from this token to catch up.
     */
    | { type: 'lagged'; session: string; offset: number; generation: string }
    /** The file was truncated or replaced: what was received no longer applies. Subscribe again from the start. */
    | { type: 'reset'; session: string; generation: string }
    | { type: 'error'; code: ErrorCode; message: string; session?: string };

export type ErrorCode = 'not-found' | 'gone' | 'bad-request' | 'forbidden' | 'internal';

export type ClientMessage =
    /** Send the newest `limit` sessions, then every change. */
    | { type: 'watch-catalog'; limit?: number }
    | { type: 'unwatch-catalog' }
    /** `subagents`: also the session's sub-agents' logs, tagged with their `agent`. */
    | { type: 'subscribe'; session: string; from?: From; subagents?: boolean }
    | { type: 'unsubscribe'; session: string };

/** A resume token as one string (an SSE event id): `generation:offset`. */
export const formatResumeToken = (token: ResumeToken): string => `${token.generation}:${token.offset}`;

export const parseResumeToken = (text: string | null | undefined): ResumeToken | undefined => {
    const match = /^(.+):(\d+)$/.exec(text ?? '');
    return match ? { generation: match[1]!, offset: Number(match[2]) } : undefined;
};

/** A `from` as one string (an SSE query parameter): `start`, `end`, `turns:-1`. */
export const parseFrom = (text: string | null | undefined): From | undefined => {
    if (text === 'start' || text === 'end') return text;
    const turns = /^turns:(-?\d+)$/.exec(text ?? '');
    return turns ? { turns: Number(turns[1]) } : undefined;
};

/** Parses a message from the other side; undefined when it isn't one. */
export const parseMessage = <T extends { type: string }>(data: unknown): T | undefined => {
    if (typeof data !== 'string') return undefined;
    try {
        const message = JSON.parse(data) as unknown;
        return message && typeof message === 'object' && typeof (message as { type?: unknown }).type === 'string' ? (message as T) : undefined;
    } catch {
        return undefined;
    }
};
