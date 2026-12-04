import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
    TranscriptClient,
    type CatalogEntry,
    type ConnectionState,
    type From,
    type TranscriptClientOptions,
    type TranscriptSource,
} from '@conversationjs/core';

/*
  Live sessions from @conversationjs/server, in React:

    const client = useTranscriptClient('/__conversationjs/v1/ws');
    const { sessions, state } = useLiveSessions(client);     // the list, live, with each session's state
    const source = useLiveSession(client, selectedId);       // a TranscriptSource, for useTranscriptPlayer
    const { frame } = useTranscriptPlayer(source, { history: 1, stats: true });
*/

/** A TranscriptClient for `url` (relative, http(s) or ws(s)), closed when the url changes or the component unmounts; null without a url. */
export const useTranscriptClient = (url: string | null | undefined, options?: Omit<TranscriptClientOptions, 'WebSocket'>): TranscriptClient | null => {
    const [client, setClient] = useState<TranscriptClient | null>(null);
    const optionsKey = JSON.stringify(options ?? {});
    useEffect(() => {
        if (!url) {
            setClient(null);
            return undefined;
        }
        const next = new TranscriptClient(url, JSON.parse(optionsKey) as TranscriptClientOptions);
        setClient(next);
        return () => next.close();
    }, [url, optionsKey]);
    return client;
};

const NO_SESSIONS: readonly CatalogEntry[] = [];
const noop = () => () => {};

/** The server's sessions, newest first, kept current; and the connection's state. */
export const useLiveSessions = (client: TranscriptClient | null): { sessions: readonly CatalogEntry[]; state: ConnectionState } => {
    const subscribe = useMemo(() => (client ? (listener: () => void) => client.onChange(listener) : noop), [client]);
    const sessions = useSyncExternalStore(
        subscribe,
        () => client?.sessions ?? NO_SESSIONS,
        () => NO_SESSIONS,
    );
    const state = useSyncExternalStore(
        subscribe,
        () => client?.state ?? 'closed',
        () => 'closed' as ConnectionState,
    );
    return { sessions, state };
};

/** A session as a TranscriptSource (stable while the client, id and options stay the same); null without them. `subagents`: its sub-agents' work too, drawn under their calls. */
export const useLiveSession = (
    client: TranscriptClient | null,
    id: string | null | undefined,
    options: { from?: From; subagents?: boolean } = {},
): TranscriptSource | null => {
    const fromKey = JSON.stringify(options.from ?? 'start');
    const subagents = options.subagents === true;
    return useMemo(() => (client && id ? client.open(id, { from: JSON.parse(fromKey) as From, subagents }) : null), [client, id, fromKey, subagents]);
};
