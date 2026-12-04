import { useSyncExternalStore } from 'react';
import { formatClock } from '@conversationjs/react';
import type { PreviewBridge } from './bridge';

/*
  The React code page's player controls, in the sidebar, as a music player has them: restart, play/pause, skip to the
  end, a seek bar and the time. They drive the preview's player through the bridge; seeking leaves it playing or
  paused as it was. "Start here" writes the position into the code (`startAt`).
*/

const Icon = ({ d }: { d: string }) => (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path d={d} fill="currentColor" />
    </svg>
);
const RESTART = 'M3 2.5h2v11H3zM14 2.5v11L6 8z';
const PLAY = 'M4 2.5v11l9-5.5z';
const PAUSE = 'M4 2.5h3v11H4zM9 2.5h3v11H9z';
const END = 'M11 2.5h2v11h-2zM2 2.5v11L10 8z';

export interface PreviewTransportProps {
    bridge: PreviewBridge;
    /** The code's start position (ms), 0 for the beginning. */
    startAt: number;
    onStartAt(ms: number): void;
    /** Why there's nothing to drive, when the preview isn't running (the live form without sessions, say). */
    idle?: string;
}

export const PreviewTransport = ({ bridge, startAt, onStartAt, idle }: PreviewTransportProps) => {
    // The same version on the server (the static build renders this page ahead of time): no player there yet.
    useSyncExternalStore(
        bridge.subscribe,
        () => bridge.version,
        () => bridge.version,
    );
    const player = bridge.current;
    if (!player) return <p className="hint">{idle ?? 'The code shows no player this page can drive: the preview runs as it is.'}</p>;

    const { position, duration, playing, live, status } = player;
    const at = Math.min(position, duration);
    const seekable = (!live || status === 'ended') && duration > 0;
    const here = Math.round(at / 100) * 100;
    return (
        <div className="preview-transport">
            <div className="preview-buttons">
                <button type="button" aria-label="Restart" title="Restart" onClick={() => player.restart()}>
                    <Icon d={RESTART} />
                </button>
                <button
                    type="button"
                    className="primary"
                    aria-label={playing ? 'Pause' : 'Play'}
                    title={playing ? 'Pause' : 'Play'}
                    onClick={() => player.toggle()}
                >
                    <Icon d={playing ? PAUSE : PLAY} />
                </button>
                <button type="button" aria-label="Skip to the end" title="Skip to the end" onClick={() => player.skipToEnd()} disabled={!seekable}>
                    <Icon d={END} />
                </button>
                <span className="time">
                    {formatClock(at)} / {formatClock(duration)}
                </span>
            </div>
            <input
                type="range"
                min={0}
                max={Math.max(1, duration)}
                step={100}
                value={at}
                disabled={!seekable}
                aria-label="Position in the preview"
                aria-valuetext={`${formatClock(at)} of ${formatClock(duration)}`}
                onChange={(event) => player.seek(Number(event.target.value))}
            />
            <div className="preview-start">
                <span>The code starts at {startAt > 0 ? formatClock(startAt) : 'the beginning'}.</span>
                <button type="button" className="link" disabled={here === startAt} onClick={() => onStartAt(here)}>
                    Start here
                </button>
                {startAt > 0 && (
                    <button type="button" className="link" onClick={() => onStartAt(0)}>
                        From the beginning
                    </button>
                )}
            </div>
        </div>
    );
};
