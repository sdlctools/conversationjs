/**
 * @conversationjs/server — Claude Code session logs, served to the browser live.
 *
 * docs/design/live-streaming.md: ClaudeHome (the on-disk layout) → Catalog
 * (sessions and their state, pushed live) → Hub (one tail per log, any
 * number of readers) → protocol v1 over WebSocket, SSE and HTTP.
 */
export {
    createConversationServer,
    serve,
    conversationsVitePlugin,
    sessionsOptedIn,
    SESSIONS_ENV,
    type ConversationServer,
    type ConversationServerOptions,
    type VitePluginOptions,
} from './server';
export { Catalog, type CatalogChange, type CatalogOptions } from './catalog';
export { Hub, type Flow, type HubOptions } from './hub';
export { FileTail, lineAlignedEnd, type TailChunk } from './tail';
export { ClaudeHome, DEFAULT_PROJECTS_DIR, projectFolderFor, type SessionFile, type AgentFile } from './claude-home';
export { readLogInfo, stateOf, DEFAULT_LIMITS, type LogInfo, type StateLimits } from './log-info';
export { checkAccess, isLocalHost, isLocalOrigin, type AccessOptions } from './access';
