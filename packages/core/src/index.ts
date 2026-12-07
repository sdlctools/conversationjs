/**
 * @conversationjs/core — Claude Code session logs, replayed as a terminal.
 *
 * Read a log (`TranscriptParser`), play it on a clock (`Player`), feed it
 * from text, a URL, a file or a live tail (`from*` sources), and draw the
 * frames however you like (`@conversationjs/react` draws them in React).
 */
export * from './types';
export { THEMES, TERMINAL_METRICS, cssVariableName, themeCssVariables, solidColor, type Theme, type ThemeColors } from './theme';
export { TranscriptParser, parseTranscript, cleanPromptText, type ParserChange } from './parser';
export {
    Player,
    createPlayer,
    frameAt,
    finalFrame,
    DEFAULT_TIMING,
    SPINNER_GLYPHS,
    WORKING_VERBS,
    DONE_VERBS,
    PLAYER_DEFAULTS,
    type Timing,
    type PlayerOptions,
    type HistoryMode,
    type PlayerListener,
    type SettledLine,
} from './player';
export {
    TranscriptSearch,
    searchPattern,
    searchText,
    markKey,
    markLine,
    type SearchScope,
    type SearchQuery,
    type SearchMatch,
    type MarkRange,
    type MarkedSpan,
    type TranscriptSearchOptions,
    type SettledLinesSource,
} from './search';
export {
    BUILTIN_TOOLS,
    DEFAULT_LIMITS,
    presentTool,
    toolContext,
    resultLines,
    diffLines,
    moreLine,
    type Limits,
    type ToolContext,
    type ToolPresenter,
    type ToolPresenters,
} from './tools';
export {
    fromText,
    fromRecords,
    fromFile,
    fromFileHandle,
    fromUrl,
    fromEventSource,
    type TranscriptSource,
    type TranscriptSink,
    type FollowOptions,
    type UrlOptions,
    type StreamInfo,
} from './sources';
export { scriptToRecords, scriptToLogs, scriptToJsonl, type SessionScript, type ScriptTurn, type ScriptStep, type ScriptAgentLog } from './script';
export {
    markdownLines,
    inlineSpans,
    plainLines,
    lineText,
    revealLines,
    charCount,
    formatDuration,
    formatClock,
    formatTokens,
    formatBytes,
    relativePath,
    truncate,
} from './text';
export {
    StatsTracker,
    computeStats,
    usageFromApi,
    type StatsOptions,
    type ConversationStats,
    type StatsPoint,
    type RequestSample,
    type ModelTotals,
    type TurnStats,
    type ToolStats,
    type Compaction,
    type RateLimitWindow,
    type ReportedTotals,
} from './stats';
export {
    DEFAULT_PRICES,
    DEFAULT_CONTEXT_WINDOWS,
    PRICES_AS_OF,
    WEB_SEARCH_USD,
    US_GEO_MULTIPLIER,
    priceOf,
    contextWindowOf,
    baseModel,
    requestCost,
    promptTokens,
    emptyUsage,
    addUsage,
    type TokenUsage,
    type TokenPrices,
    type ModelPrice,
    type PriceTable,
    type CostOptions,
} from './pricing';
export { isSubagentRecord, classifyUserRecord, type ParserOptions, type UserRecordKind } from './parser';
export {
    PROTOCOL_VERSION,
    formatResumeToken,
    parseResumeToken,
    parseMessage,
    parseFrom,
    type Skipped,
    type SessionState,
    type CatalogEntry,
    type From,
    type ResumeToken,
    type ServerMessage,
    type ClientMessage,
    type ErrorCode,
} from './protocol';
export { TranscriptClient, webSocketUrl, type TranscriptClientOptions, type ConnectionState } from './client';
