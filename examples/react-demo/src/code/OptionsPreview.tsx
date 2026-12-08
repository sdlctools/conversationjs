import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { fromText, TranscriptPlayer } from '@conversationjs/react';
import type { CodeProps } from '@conversationjs/react/code';
import { elementAttributes, type ElementAttributesOptions } from '@conversationjs/element/code';
import { ConversationPlayerElement } from '@conversationjs/element/class';
import type { PreviewBridge } from './bridge';

/*
  Get the code's preview: the library's player, drawn by the page from the options the code is written from, as the
  Player tab draws it (docs/design/live-code-preview.md, decisions 10 to 12). Nothing here compiles, evaluates or puts
  markup into the page: <conversation-player> is made with the DOM and given the attributes the element generator
  writes (`elementAttributes`), React's component tab renders `TranscriptPlayer` with the same props. The log is given
  as a source, read from the page's own text, never fetched. Every change of the options is a new player; it reports
  to the sidebar through the bridge, which resumes it where the reader left the last one.
*/

/** What an element tells the sidebar about. */
const EVENTS = ['timeupdate', 'play', 'pause', 'loadeddata', 'ended', 'error'] as const;

/** Registers the element, once, unless something else holds the name. */
const defineElement = (): void => {
    if (!customElements.get('conversation-player')) customElements.define('conversation-player', ConversationPlayerElement);
};

export interface PreviewLog {
    text: string;
    /** The path the code names it by. */
    path: string;
}

export interface OptionsPreviewProps {
    /** React's component (`TranscriptPlayer`), or the element. */
    component: boolean;
    /** The log, for a replay; null with `live`. */
    log: PreviewLog | null;
    /** A live session from @conversationjs/server, instead of the log. */
    live?: ElementAttributesOptions['live'];
    props: CodeProps;
    bridge: PreviewBridge;
}

const ElementPreview = ({ log, live, props, bridge }: Omit<OptionsPreviewProps, 'component'>) => {
    const host = useRef<HTMLDivElement>(null);
    // The log is given as a source, so its `src` (the path on the reader's own site) stays out.
    const attributes = elementAttributes({ ...(live ? { live } : { log: log?.path }), props }).filter(([name]) => name !== 'src');
    const key = JSON.stringify(attributes);
    const replay = !live;

    useEffect(() => {
        defineElement();
        const player = document.createElement('conversation-player') as ConversationPlayerElement;
        for (const [name, value] of JSON.parse(key) as [string, string | true][]) player.setAttribute(name, value === true ? '' : value);
        if (replay && log) player.source = fromText(log.text, log.path);
        const report = () => bridge.report(player, player);
        for (const type of EVENTS) player.addEventListener(type, report);
        host.current!.replaceChildren(player);
        report();
        return () => {
            for (const type of EVENTS) player.removeEventListener(type, report);
            bridge.leave(player);
            player.remove();
        };
    }, [key, replay, log, bridge]);

    return <div className="code-preview" ref={host} />;
};

const ComponentPreview = ({ log, props, bridge }: { log: PreviewLog; props: CodeProps; bridge: PreviewBridge }) => {
    const source = useMemo(() => fromText(log.text, log.path), [log]);
    const owner = useRef({}).current;
    useLayoutEffect(() => () => bridge.leave(owner), [owner, bridge]);
    // The handle is new on every render of the player: each one reports; null (between two) is not a leave.
    return (
        <div className="code-preview">
            <TranscriptPlayer {...props} source={source} ref={(controls) => void (controls && bridge.report(owner, controls))} />
        </div>
    );
};

export const OptionsPreview = ({ component, log, live, props, bridge }: OptionsPreviewProps) => {
    // A new player for every change of the options (the bridge carries the position over).
    const key = JSON.stringify([component, log?.path, live, props]);
    if (component && !live && log) return <ComponentPreview key={key} log={log} props={props} bridge={bridge} />;
    return <ElementPreview key={key} log={log} {...(live && { live })} props={props} bridge={bridge} />;
};
