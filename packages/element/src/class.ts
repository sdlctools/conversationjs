/**
 * @conversationjs/element/class — the element's class without defining `<conversation-player>`: to register a subclass
 * under that name, or the element under another.
 *
 *   import { ConversationPlayerElement } from '@conversationjs/element/class';
 *   customElements.define('conversation-player', class extends ConversationPlayerElement { … });
 */
export { ConversationPlayerElement, defineConversationPlayer, ATTRIBUTES } from './element';
