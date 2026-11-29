import type { Flow } from './hub';

/*
  Flow control for a connection, from how much it has buffered but not yet
  sent: above `high`, live lines are piling up (the subscription lags);
  history waits until it is below `low` again.
*/

export interface WaterMarks {
    /** Bytes buffered above which a connection is falling behind (default 4 MB). */
    highWaterMark?: number;
    /** Bytes buffered below which history is sent again (default 1 MB). */
    lowWaterMark?: number;
}

const POLL_MS = 20;

export const flowFor = (buffered: () => number, open: () => boolean, marks: WaterMarks = {}): Flow => {
    const high = marks.highWaterMark ?? 4 * 1024 * 1024;
    const low = marks.lowWaterMark ?? 1024 * 1024;
    return {
        full: () => buffered() > high,
        wait: () =>
            new Promise<void>((done) => {
                const check = () => (buffered() <= low || !open() ? done() : setTimeout(check, POLL_MS));
                check();
            }),
    };
};
