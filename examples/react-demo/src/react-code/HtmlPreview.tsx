import { useEffect, useRef } from 'react';
import { fromText, type TranscriptSource } from '@conversationjs/react';
import { ConversationPlayerElement } from '@conversationjs/element/class';
import type { PreviewBridge } from './bridge';
import type { VirtualFiles } from './runner';

/*
  The code page's preview of HTML: the editor's markup, put into the page as it is, with the page's own
  <conversation-player>. That element is the library's, subclassed (sourceForUrl, its extension point) so that `src`
  reads the log the page holds under that path before going to the network: the code shown is the code that runs,
  path included. The markup's <script> tags are left out: the page already has the element.
*/

class PagePlayer extends ConversationPlayerElement {
    /** The page's logs, by path. */
    static files: VirtualFiles | null = null;
    protected override sourceForUrl(url: string, follow: boolean): TranscriptSource {
        const text = PagePlayer.files?.text(url);
        return text === undefined ? super.sourceForUrl(url, follow) : fromText(text, url);
    }
}
if (typeof customElements !== 'undefined' && !customElements.get('conversation-player')) customElements.define('conversation-player', PagePlayer);

/** What an element tells the sidebar about. */
const EVENTS = ['timeupdate', 'play', 'pause', 'loadeddata', 'ended', 'error'] as const;

export interface HtmlPreviewProps {
    html: string;
    files: VirtualFiles;
    /** Bump it when the files change, to run the markup again with them. */
    filesRevision?: number;
    bridge?: PreviewBridge;
    /** How long to wait after the last change (ms); the first run doesn't wait. */
    delay?: number;
}

export const HtmlPreview = ({ html, files, filesRevision = 0, bridge, delay = 300 }: HtmlPreviewProps) => {
    const host = useRef<HTMLDivElement>(null);
    const first = useRef(true);
    /** Unhooks the player now shown from the sidebar: when the next markup replaces it, or the preview goes. */
    const detach = useRef<() => void>(() => {});
    PagePlayer.files = files;

    useEffect(() => {
        const container = host.current;
        if (!container) return undefined;
        const run = () => {
            const markup = new DOMParser().parseFromString(html, 'text/html');
            for (const script of markup.querySelectorAll('script')) script.remove();
            detach.current();
            detach.current = () => {};
            container.replaceChildren(...[...markup.head.childNodes, ...markup.body.childNodes].map((node) => document.importNode(node, true)));
            const player = container.querySelector<ConversationPlayerElement>('conversation-player');
            if (!player || !bridge) return;
            const report = () => bridge.report(player, player);
            for (const type of EVENTS) player.addEventListener(type, report);
            report();
            detach.current = () => {
                for (const type of EVENTS) player.removeEventListener(type, report);
                bridge.leave(player);
            };
        };
        if (first.current) {
            first.current = false;
            run();
            return undefined;
        }
        const timer = setTimeout(run, delay);
        return () => clearTimeout(timer);
    }, [html, files, filesRevision, bridge, delay]);

    // Gone: let the sidebar know.
    useEffect(() => () => detach.current(), []);

    return <div className="code-preview html-preview" ref={host} />;
};
