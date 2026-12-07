import type { TerminalProps } from './Terminal';
import type { UseTranscriptPlayerOptions } from './useTranscriptPlayer';

/*
  The components' defaults, in one place: the components read them, and so does the code generator
  (`@conversationjs/react/code`), which writes only what differs from them. React-free, so the generator's entry
  doesn't pull React in.
*/

/** What `Terminal` does when a prop isn't given. */
export const TERMINAL_DEFAULTS = {
    rows: 18,
    scrollback: true,
    maxScrollback: 3000,
    theme: 'dark',
    chrome: true,
    label: 'Claude Code session',
    transcriptForScreenReaders: true,
    showTokens: true,
    expandable: true,
    dir: 'ltr',
} as const satisfies Partial<TerminalProps>;

/** What `useTranscriptPlayer` does when an option isn't given (beyond the player's own, `PLAYER_DEFAULTS`). */
export const TRANSCRIPT_PLAYER_HOOK_DEFAULTS = {
    autoPlay: true,
    reducedMotion: 'respect',
    startAt: 0,
} as const satisfies UseTranscriptPlayerOptions;

/** What `TranscriptPlayer` adds. */
export const TRANSCRIPT_PLAYER_DEFAULTS = {
    showRestart: false,
    showControls: false,
} as const;
