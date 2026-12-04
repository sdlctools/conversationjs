import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { CatalogEntry, ConnectionState, TranscriptClient, TranscriptSource } from '@conversationjs/core';
import { useLiveSession, useLiveSessions } from '../src/index';

/** A stand-in for a TranscriptClient: what the hooks use of it. */
const fakeClient = () => {
    const listeners = new Set<() => void>();
    const opened: string[] = [];
    const client = {
        sessions: [] as readonly CatalogEntry[],
        state: 'connecting' as ConnectionState,
        onChange(listener: () => void) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
        open(id: string): TranscriptSource {
            opened.push(id);
            return { live: true, label: id, start: () => () => {} };
        },
    };
    const change = (update: Partial<Pick<typeof client, 'sessions' | 'state'>>) => {
        Object.assign(client, update);
        listeners.forEach((listener) => listener());
    };
    return { client: client as unknown as TranscriptClient, change, opened };
};

const entry = (id: string, state: CatalogEntry['state']): CatalogEntry => ({ id, project: '-w', size: 1, mtime: 1, state });

describe('live sessions in React', () => {
    it('follows the session list and the connection as they change', () => {
        const { client, change } = fakeClient();
        const { result } = renderHook(() => useLiveSessions(client));
        expect(result.current).toEqual({ sessions: [], state: 'connecting' });
        act(() => change({ state: 'open', sessions: [entry('a', 'working')] }));
        expect(result.current.state).toBe('open');
        expect(result.current.sessions.map((s) => `${s.id}:${s.state}`)).toEqual(['a:working']);
        act(() => change({ sessions: [entry('a', 'waiting'), entry('b', 'idle')] }));
        expect(result.current.sessions.map((s) => `${s.id}:${s.state}`)).toEqual(['a:waiting', 'b:idle']);
    });

    it('is empty and closed without a client', () => {
        const { result } = renderHook(() => useLiveSessions(null));
        expect(result.current).toEqual({ sessions: [], state: 'closed' });
    });

    it('opens a session once per client and id, as a stable source', () => {
        const { client, opened } = fakeClient();
        const { result, rerender } = renderHook(({ id }) => useLiveSession(client, id), { initialProps: { id: 'a' as string | null } });
        const first = result.current;
        rerender({ id: 'a' });
        expect(result.current).toBe(first);
        rerender({ id: 'b' });
        expect(opened).toEqual(['a', 'b']);
        rerender({ id: null });
        expect(result.current).toBeNull();
    });
});
