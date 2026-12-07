import { forwardRef, useId, useImperativeHandle, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { ControlsBar } from './ControlsBar';
import { TRANSCRIPT_PLAYER_DEFAULTS } from './defaults';
import { Terminal, type TerminalProps } from './Terminal';
import { useTranscriptPlayer, type SourceInput, type TranscriptPlayerControls, type UseTranscriptPlayerOptions } from './useTranscriptPlayer';
import { useTranscriptSearch } from './useTranscriptSearch';

/*
  The whole thing in one component: a source in, a playing terminal out,
  with a play/pause button in its title bar (moving content longer than
  five seconds must be stoppable — WCAG 2.2.2). With `showControls`, a ⋯
  button beside it opens the controls: for now, search through the session
  (docs/design/player-controls.md).

    <TranscriptPlayer source={useMemo(() => fromUrl('/session.jsonl'), [])} title="~/app — claude" loop />
*/

export interface TranscriptPlayerProps extends UseTranscriptPlayerOptions, Omit<TerminalProps, 'frame' | 'actions' | 'toolbar' | 'search' | 'onKeyDown'> {
    source: SourceInput;
    /** Labels for the buttons, for translation. */
    labels?: { play?: string; pause?: string; restart?: string; controls?: string };
    /** Show a restart button beside play/pause (default false). */
    showRestart?: boolean;
    /**
     * Show a ⋯ button beside play/pause that opens the controls, under the title bar: search through the session,
     * with Ctrl+F (Cmd+F) while the focus is in the player (default false).
     */
    showControls?: boolean;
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
const MoreIcon = () => (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path
            d="M1.5 8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M6.5 8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M11.5 8a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0"
            fill="currentColor"
        />
    </svg>
);
const RestartIcon = () => (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path d="M8 3a5 5 0 1 1-4.9 6h1.6A3.5 3.5 0 1 0 8 4.5V7L4.5 3.75 8 .5z" fill="currentColor" />
    </svg>
);

export const TranscriptPlayer = forwardRef<TranscriptPlayerControls, TranscriptPlayerProps>(function TranscriptPlayer(props, ref) {
    const {
        source,
        labels,
        showRestart = TRANSCRIPT_PLAYER_DEFAULTS.showRestart,
        showControls = TRANSCRIPT_PLAYER_DEFAULTS.showControls,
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
    const controlsLabel = labels?.controls ?? 'Controls';

    const search = useTranscriptSearch(controls, terminal);
    const barId = useId();
    const moreButton = useRef<HTMLButtonElement>(null);
    // Asks the bar's field to take the focus again (Ctrl+F while it's open).
    const [focusKey, setFocusKey] = useState(0);
    const open = showControls && search.open;
    const openBar = () => {
        search.setOpen(true);
        setFocusKey((key) => key + 1);
    };
    const closeBar = () => {
        search.setOpen(false);
        moreButton.current?.focus();
    };
    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        // Ctrl+F (Cmd+F) inside the player opens its search; outside it, the browser's own find works as usual.
        if (!showControls || !(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f') return;
        event.preventDefault();
        openBar();
    };

    return (
        <Terminal
            {...terminal}
            frame={controls.frame}
            search={open ? search.terminal : undefined}
            onKeyDown={showControls ? onKeyDown : undefined}
            toolbar={open ? <ControlsBar id={barId} search={search} onClose={closeBar} focusKey={focusKey} /> : undefined}
            actions={
                <>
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
                    {showControls && (
                        <button
                            ref={moreButton}
                            type="button"
                            className="cvj-button"
                            aria-label={controlsLabel}
                            title={`${controlsLabel} (Ctrl+F)`}
                            aria-expanded={open}
                            aria-controls={open ? barId : undefined}
                            aria-keyshortcuts="Control+F Meta+F"
                            onClick={() => (open ? closeBar() : openBar())}
                        >
                            <MoreIcon />
                        </button>
                    )}
                    {actions?.(controls)}
                </>
            }
        />
    );
});
