import { useEffect, useRef } from 'react';
import type { PreviewBridge } from './bridge';
import { definePagePlayer, PagePlayer } from './pagePlayer';
import type { VirtualFiles } from './runner';

/*
  The code page's preview of HTML: the editor's markup, put into the page as it is, with the page's own
  <conversation-player> (pagePlayer.ts: it reads the logs the page holds, and reports to the sidebar itself). The
  markup's <script> tags are left out: the page already has the element.
*/

definePagePlayer();

export interface HtmlPreviewProps {
    html: string;
    /** The page's files; new ones (by identity) run the markup again with them. */
    files: VirtualFiles;
    bridge?: PreviewBridge;
    /** How long to wait after the last change (ms); the first run doesn't wait. */
    delay?: number;
}

export const HtmlPreview = ({ html, files, bridge, delay = 300 }: HtmlPreviewProps) => {
    const host = useRef<HTMLDivElement>(null);
    const first = useRef(true);
    PagePlayer.files = files;
    PagePlayer.bridge = bridge ?? null;

    useEffect(() => {
        const container = host.current;
        if (!container) return undefined;
        const run = () => {
            const markup = new DOMParser().parseFromString(html, 'text/html');
            for (const script of markup.querySelectorAll('script')) script.remove();
            container.replaceChildren(...[...markup.head.childNodes, ...markup.body.childNodes].map((node) => document.importNode(node, true)));
        };
        if (first.current) {
            first.current = false;
            run();
            return undefined;
        }
        const timer = setTimeout(run, delay);
        return () => clearTimeout(timer);
    }, [html, files, bridge, delay]);

    return <div className="code-preview html-preview" ref={host} />;
};
