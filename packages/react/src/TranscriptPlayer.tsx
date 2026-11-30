import { forwardRef, useImperativeHandle, type ReactNode } from 'react';
import { formatClock } from '@conversationjs/core';
import { TRANSCRIPT_PLAYER_DEFAULTS } from './defaults';
import { Terminal, type TerminalProps } from './Terminal';
import { useTranscriptPlayer, type SourceInput, type TranscriptPlayerControls, type UseTranscriptPlayerOptions } from './useTranscriptPlayer';

/*
  The whole thing in one component: a source in, a playing terminal out,
  with a play/pause button in its title bar (moving content longer than
  five seconds must be stoppable — WCAG 2.2.2).

    <TranscriptPlayer source={useMemo(() => fromUrl('/session.jsonl'), [])} title="~/app — claude" loop />
*/

export interface TranscriptPlayerProps extends UseTranscriptPlayerOptions, Omit<TerminalProps, 'frame' | 'actions'> {
    source: SourceInput;
    /** Labels for the buttons and the seek bar, for translation. */
    labels?: { play?: string; pause?: string; restart?: string; seek?: string };
    /** Show a restart button beside play/pause (default false). */
    showRestart?: boolean;
    /** Show a small seek bar and the time in the title bar, before the buttons (default false). */
    showSeekBar?: boolean;
    /** More buttons for the title bar, after the built-in ones; given the controls. */
    actions?: (controls: TranscriptPlayerControls) => ReactNode;
}

const PlayIcon = () => (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path d="M4 2.5v11l9-5.5z" fill="currentColor" />
    </svg>
);
const PauseIcon = () => (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path d="M4 2.5h3v11H4zM9 2.5h3v11H9z" fill="currentColor" />
    </svg>
);
const RestartIcon = () => (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path d="M8 3a5 5 0 1 1-4.9 6h1.6A3.5 3.5 0 1 0 8 4.5V7L4.5 3.75 8 .5z" fill="currentColor" />
    </svg>
);

/** A slider over the replay and the time; still while a live log is being followed (there is no end to seek to). */
const SeekBar = ({ controls, label }: { controls: TranscriptPlayerControls; label: string }) => {
    const { position, duration, seek, live, status } = controls;
    const at = Math.min(position, duration);
    return (
        <span className="cvj-seek">
            <input
                type="range"
                className="cvj-seek-range"
                min={0}
                max={Math.max(1, duration)}
                step={100}
                value={at}
                disabled={(live && status !== 'ended') || duration === 0}
                aria-label={label}
                aria-valuetext={`${formatClock(at)} of ${formatClock(duration)}`}
                onChange={(event) => seek(Number(event.target.value))}
            />
            <span className="cvj-seek-time" aria-hidden>
                {formatClock(at)} / {formatClock(duration)}
            </span>
        </span>
    );
};

export const TranscriptPlayer = forwardRef<TranscriptPlayerControls, TranscriptPlayerProps>(function TranscriptPlayer(props, ref) {
    const {
        source,
        labels,
        showRestart = TRANSCRIPT_PLAYER_DEFAULTS.showRestart,
        showSeekBar = TRANSCRIPT_PLAYER_DEFAULTS.showSeekBar,
        actions,
        // player options
        autoPlay,
        reducedMotion,
        startAt,
        speed,
        loop,
        history,
        maxLag,
        showThinking,
        timing,
        limits,
        tools,
        verbs,
        doneVerbs,
        // terminal props
        ...terminal
    } = props;
    const controls = useTranscriptPlayer(source, {
        autoPlay,
        reducedMotion,
        startAt,
        speed,
        loop,
        history,
        maxLag,
        showThinking,
        timing,
        limits,
        tools,
        verbs,
        doneVerbs,
    });
    useImperativeHandle(ref, () => controls, [controls]);
    const playLabel = labels?.play ?? 'Play the session';
    const pauseLabel = labels?.pause ?? 'Pause the session';

    return (
        <Terminal
            {...terminal}
            frame={controls.frame}
            actions={
                <>
                    {showSeekBar && <SeekBar controls={controls} label={labels?.seek ?? 'Position in the session'} />}
                    {showRestart && (
                        <button
                            type="button"
                            className="cvj-button"
                            aria-label={labels?.restart ?? 'Restart the session'}
                            title={labels?.restart ?? 'Restart'}
                            onClick={controls.restart}
                        >
                            <RestartIcon />
                        </button>
                    )}
                    <button
                        type="button"
                        className="cvj-button"
                        aria-label={controls.playing ? pauseLabel : playLabel}
                        title={controls.playing ? pauseLabel : playLabel}
                        onClick={controls.toggle}
                    >
                        {controls.playing ? <PauseIcon /> : <PlayIcon />}
                    </button>
                    {actions?.(controls)}
                </>
            }
        />
    );
});
