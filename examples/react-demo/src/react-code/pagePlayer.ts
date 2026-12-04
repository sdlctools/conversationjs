import { fromText, type TranscriptSource } from '@conversationjs/react';
import { ConversationPlayerElement } from '@conversationjs/element/class';
import type { PreviewBridge } from './bridge';
import type { VirtualFiles } from './runner';

/*
  The code page's <conversation-player>: the library's element, subclassed twice over. `sourceForUrl` (its extension
  point) reads the log the page holds under that path before going to the network, so the code shown is the code that
  runs, path included. And the element reports to the page's bridge itself, when it connects and when it goes, so the
  sidebar drives it whoever put it there: the HTML preview's markup, or React rendering the React 19 code
  (docs/design/react-element.md).
*/

/** What an element tells the sidebar about. */
const EVENTS = ['timeupdate', 'play', 'pause', 'loadeddata', 'ended', 'error'] as const;

export class PagePlayer extends ConversationPlayerElement {
    /** The page's logs, by path: set by the preview showing. */
    static files: VirtualFiles | null = null;
    /** The page's link to the sidebar: set by the preview showing. */
    static bridge: PreviewBridge | null = null;

    private reportingTo: PreviewBridge | null = null;
    private readonly report = () => this.reportingTo?.report(this, this);

    protected override sourceForUrl(url: string, follow: boolean): TranscriptSource {
        const text = PagePlayer.files?.text(url);
        return text === undefined ? super.sourceForUrl(url, follow) : fromText(text, url);
    }

    override connectedCallback(): void {
        super.connectedCallback();
        this.reportingTo = PagePlayer.bridge;
        if (!this.reportingTo) return;
        for (const type of EVENTS) this.addEventListener(type, this.report);
        this.report();
    }

    override disconnectedCallback(): void {
        super.disconnectedCallback();
        for (const type of EVENTS) this.removeEventListener(type, this.report);
        this.reportingTo?.leave(this);
        this.reportingTo = null;
    }
}

/** Registers the page's element, once, unless something else holds the name. */
export const definePagePlayer = (): void => {
    if (typeof customElements !== 'undefined' && !customElements.get('conversation-player')) customElements.define('conversation-player', PagePlayer);
};
