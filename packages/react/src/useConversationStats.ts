import { useEffect, useMemo, useState } from 'react';
import { fromText, StatsTracker, type ConversationStats, type StatsOptions } from '@conversationjs/core';
import type { SourceInput } from './useTranscriptPlayer';

/*
  A conversation's figures without replaying it: the final ones for a
  finished log, kept current for a live one. Updates are batched to one per
  animation frame, so reading a long log doesn't render once per record.
  Keep `source` in `useMemo`; `options` are compared by value.
*/

export interface ConversationStatsState {
    /** Undefined until a source is given. */
    stats: ConversationStats | undefined;
    tracker: StatsTracker | undefined;
    /** `loading` until the source's history is read (a finished log: until it ends). */
    status: 'idle' | 'loading' | 'ready' | 'error';
    error: unknown;
}

const nextFrame = (run: () => void): (() => void) => {
    if (typeof requestAnimationFrame === 'function') {
        const handle = requestAnimationFrame(run);
        return () => cancelAnimationFrame(handle);
    }
    const handle = setTimeout(run, 16);
    return () => clearTimeout(handle);
};

export const useConversationStats = (source: SourceInput, options: StatsOptions = {}): ConversationStatsState => {
    const resolved = useMemo(() => (typeof source === 'string' ? fromText(source) : (source ?? null)), [source]);
    const optionsKey = JSON.stringify(options);
    const [state, setState] = useState<ConversationStatsState>({ stats: undefined, tracker: undefined, status: 'idle', error: undefined });

    useEffect(() => {
        if (!resolved) {
            setState({ stats: undefined, tracker: undefined, status: 'idle', error: undefined });
            return undefined;
        }
        const tracker = new StatsTracker(JSON.parse(optionsKey) as StatsOptions);
        let status: ConversationStatsState['status'] = 'loading';
        let error: unknown;
        let cancel: (() => void) | undefined;
        const publish = () => {
            cancel = undefined;
            setState({ stats: tracker.snapshot(), tracker, status, error });
        };
        const schedule = () => {
            cancel ??= nextFrame(publish);
        };
        const unsubscribe = tracker.subscribe(schedule);
        const stop = resolved.start({
            write: (chunk) => tracker.write(chunk),
            records: (records) => tracker.addRecords(records),
            historyEnd: () => {
                status = 'ready';
                schedule();
            },
            end: () => {
                tracker.end();
                status = 'ready';
                schedule();
            },
            error: (reason) => {
                status = 'error';
                error = reason;
                schedule();
            },
        });
        publish();
        return () => {
            stop();
            unsubscribe();
            cancel?.();
        };
    }, [resolved, optionsKey]);

    return state;
};
