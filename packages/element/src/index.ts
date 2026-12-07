/**
 * @conversationjs/element — Claude Code session logs, replayed as a terminal, for any framework or plain HTML.
 *
 *   import '@conversationjs/element';   // defines <conversation-player>
 *   <conversation-player src="/conversations/0f3c….jsonl" theme="light" loop></conversation-player>
 */
import { defineConversationPlayer } from './element';

export { ConversationPlayerElement, defineConversationPlayer, ATTRIBUTES } from './element';
export { TerminalView, TERMINAL_VIEW_DEFAULTS, type TerminalViewOptions, type ViewSearch } from './render/terminal-view';
export { ControlsBar, type ControlsHost } from './controls';
export { FollowOutput } from './render/follow';
export { Playback, EMPTY_FRAME, type PlaybackOptions, type PlaybackStatus, type PlaybackChange, type PlaybackEnvironment } from './playback';

defineConversationPlayer();
