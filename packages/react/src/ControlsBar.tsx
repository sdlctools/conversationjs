import { useEffect, useRef, type KeyboardEvent } from 'react';
import { searchCountText, type TranscriptSearchControls } from './useTranscriptSearch';

/*
  The player's controls, a bar under the title bar (docs/design/player-controls.md): for now, search. The scope
  switch (Messages / Everything), the field, the three toggles, the count, the arrows and the close button. The count
  is shown; screen readers hear the announcement instead (a polite live region), since the drawn transcript is hidden
  from them.
*/

const ChevronIcon = ({ up }: { up: boolean }) => (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path d={up ? 'M3.5 10.5 8 6l4.5 4.5' : 'M3.5 5.5 8 10l4.5-4.5'} fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
);
const CloseIcon = () => (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden>
        <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="1.6" />
    </svg>
);

export interface ControlsBarProps {
    id: string;
    search: TranscriptSearchControls;
    /** Close the bar (× or Escape); the focus goes back to the ⋯ button. */
    onClose: () => void;
    /** Changes when the bar is asked to take the focus again (Ctrl+F while it's open). */
    focusKey: number;
}

export const ControlsBar = ({ id, search, onClose, focusKey }: ControlsBarProps) => {
    const field = useRef<HTMLInputElement>(null);
    useEffect(() => {
        field.current?.focus();
        field.current?.select();
    }, [focusKey]);

    const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            onClose();
        }
    };
    const onFieldKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        search.go(event.shiftKey ? -1 : 1);
    };

    const count = searchCountText(search, search.query);
    const none = search.matches.length === 0;
    const toggle = (label: string, pressed: boolean, set: (on: boolean) => void, text: string, className?: string) => (
        <button type="button" className="cvj-button" aria-pressed={pressed} aria-label={label} title={label} onClick={() => set(!pressed)}>
            <span className={className} aria-hidden>
                {text}
            </span>
        </button>
    );

    return (
        <div id={id} className="cvj-controls" role="search" aria-label="Search the session" onKeyDown={onKeyDown}>
            <span className="cvj-controls-group" role="group" aria-label="Search in">
                <button type="button" className="cvj-button" aria-pressed={search.scope === 'messages'} onClick={() => search.setScope('messages')}>
                    Messages
                </button>
                <button type="button" className="cvj-button" aria-pressed={search.scope === 'everything'} onClick={() => search.setScope('everything')}>
                    Everything
                </button>
            </span>
            <input
                ref={field}
                className="cvj-controls-field"
                type="search"
                dir="auto"
                placeholder="Search the session"
                aria-label="Search the session"
                aria-invalid={search.error ? true : undefined}
                aria-keyshortcuts="Enter Shift+Enter Escape"
                value={search.query}
                onChange={(event) => search.setQuery(event.target.value)}
                onKeyDown={onFieldKeyDown}
                spellCheck={false}
                autoComplete="off"
            />
            <span className="cvj-controls-group">
                {toggle('Match case', search.matchCase, search.setMatchCase, 'Aa')}
                {toggle('Whole word', search.wholeWord, search.setWholeWord, 'ab', 'cvj-toggle-word')}
                {toggle('Regular expression', search.regex, search.setRegex, '.*')}
            </span>
            <span className={search.error ? 'cvj-controls-count cvj-controls-count-error' : 'cvj-controls-count'} aria-hidden>
                {count}
            </span>
            <span className="cvj-visually-hidden" role="status">
                {search.announcement}
            </span>
            <span className="cvj-controls-group">
                <button
                    type="button"
                    className="cvj-button"
                    aria-label="Previous match"
                    title="Previous match (Shift+Enter)"
                    disabled={none}
                    onClick={() => search.go(-1)}
                >
                    <ChevronIcon up />
                </button>
                <button type="button" className="cvj-button" aria-label="Next match" title="Next match (Enter)" disabled={none} onClick={() => search.go(1)}>
                    <ChevronIcon up={false} />
                </button>
                <button type="button" className="cvj-button" aria-label="Close the controls" title="Close (Escape)" onClick={onClose}>
                    <CloseIcon />
                </button>
            </span>
        </div>
    );
};
