/**
 * @conversationjs/element/react — <conversation-player> for React 19 and later: defines the element, as the main entry
 * does, and declares its tag for React's JSX, so TypeScript knows its attributes, properties and events.
 *
 *   import '@conversationjs/element/react';
 *   <conversation-player src="/conversations/0f3c….jsonl" theme="light" loop />
 *
 * React 19 sets a property where the element has one (`rows={12}`, `loop`, `log={text}`), an attribute otherwise
 * (`window-title`, `show-thinking`), and listens to the element's events under their own names (`onended`,
 * `ontimeupdate`). The attributes that are on by default (`chrome`, `scrollback`, `show-tokens`, `expandable`) take
 * `"false"`, a string: React removes an attribute given `false`, and a missing one is on.
 * (docs/design/react-element.md)
 */
import type { DetailedHTMLProps, HTMLAttributes } from 'react';
import type { HistoryMode, TranscriptClient, TranscriptSource } from '@conversationjs/core';
import type { ConversationPlayerElement } from './element';

export * from './index';

/** An attribute that is off unless present: `true` writes it, `false` removes it. */
type Off = boolean;
/** An attribute that is on unless `"false"`. */
type On = 'true' | 'false';
type Handler = (event: Event) => void;

/** What `<conversation-player>` takes in React 19's JSX, besides React's own HTML attributes. */
export interface ConversationPlayerAttributes {
    // The session: one of these.
    src?: string;
    follow?: Off;
    server?: string;
    session?: string;
    /** The log's text (a property). */
    log?: string | null;
    /** Any source core makes (a property). */
    source?: TranscriptSource | null;
    /** A client for live sessions, shared with others (a property). */
    client?: TranscriptClient | null;
    // How it looks.
    'window-title'?: string;
    theme?: 'dark' | 'light';
    rows?: number;
    dir?: 'ltr' | 'rtl' | 'auto';
    label?: string;
    chrome?: On;
    scrollback?: On;
    'show-tokens'?: On;
    expandable?: On;
    'reduced-motion'?: 'respect' | 'ignore';
    'play-label'?: string;
    'pause-label'?: string;
    'restart-label'?: string;
    'controls-label'?: string;
    // How it plays.
    speed?: number;
    history?: HistoryMode;
    'start-at'?: number;
    loop?: boolean;
    autoplay?: boolean;
    'show-thinking'?: Off;
    'show-restart'?: Off;
    /** A ⋯ button beside play/pause that opens the controls: search through the session. */
    'show-controls'?: Off;
    // Its events, under their own names.
    onplay?: Handler;
    onpause?: Handler;
    onended?: Handler;
    ontimeupdate?: Handler;
    onloadeddata?: Handler;
    onerror?: Handler;
}

export type ConversationPlayerProps = Omit<DetailedHTMLProps<HTMLAttributes<ConversationPlayerElement>, ConversationPlayerElement>, 'dir'> &
    ConversationPlayerAttributes;

declare module 'react' {
    // eslint-disable-next-line @typescript-eslint/no-namespace
    namespace JSX {
        interface IntrinsicElements {
            'conversation-player': ConversationPlayerProps;
        }
    }
}
