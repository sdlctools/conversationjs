/**
 * @conversationjs/react — Claude Code session logs, replayed as a terminal, in React.
 *
 *   import { TranscriptPlayer, fromUrl } from '@conversationjs/react';
 *   import '@conversationjs/react/styles.css';
 *
 * Everything from `@conversationjs/core` is re-exported, so one import does.
 */
export {
    useTranscriptPlayer,
    usePrefersReducedMotion,
    EMPTY_FRAME,
    type UseTranscriptPlayerOptions,
    type TranscriptPlayerControls,
    type PlaybackStatus,
    type SourceInput,
} from './useTranscriptPlayer';
export { Terminal, LineView, StatusLine, type TerminalProps } from './Terminal';
export { useFollowOutput, type FollowOutput } from './useFollowOutput';
export { useConversationStats, type ConversationStatsState } from './useConversationStats';
export { useTranscriptClient, useLiveSessions, useLiveSession } from './useLive';
export { TranscriptPlayer, type TranscriptPlayerProps } from './TranscriptPlayer';
export {
    useTranscriptSearch,
    searchCountText,
    type UseTranscriptSearchOptions,
    type TranscriptSearchControls,
    type TerminalSearch,
    type SearchReveal,
} from './useTranscriptSearch';
export { ControlsBar, type ControlsBarProps } from './ControlsBar';
export { TERMINAL_DEFAULTS, TRANSCRIPT_PLAYER_HOOK_DEFAULTS, TRANSCRIPT_PLAYER_DEFAULTS } from './defaults';
export { useGifExport, type GifExportState, type GifExportControls } from './useGifExport';
export * from '@conversationjs/core';
