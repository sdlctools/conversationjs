import type { CodeForm, CodeProps, LogLoading } from '@conversationjs/react/code';
import type { ElementFramework } from '@conversationjs/element/code';

/*
  Get the code's link to the live code preview, the app that runs the code (docs/design/live-code-preview.md): the
  page's options as the address's query, each only when it differs from the default, in the design's table's order.
  Options, never code: the app writes the code again from them, and reads each against its set of values
  (conversationjs-live-code-preview's src/options.ts, the other half of this contract).
*/

export const LIVE_PREVIEW_URL = 'https://play.conversationjs.dev/';

export interface LiveLinkOptions {
    framework: ElementFramework;
    reactWith: 'component' | 'element';
    form: CodeForm;
    load: LogLoading;
    cdn: boolean;
    folder: string;
    /** The component's name, as typed. */
    name: string;
    session: string;
    props: CodeProps;
}

/** The checkboxes, with the value each has when the code doesn't set it. */
const FLAGS = {
    loop: false,
    chrome: true,
    scrollback: true,
    showTokens: true,
    expandable: true,
    autoPlay: true,
    showThinking: false,
    showRestart: false,
    showControls: false,
} as const;

const defaultName = (form: CodeForm) => (form === 'live' ? 'LiveSession' : 'SessionReplay');
const defaultHistory = (form: CodeForm) => (form === 'live' ? 1 : 'animate');
const IDENTIFIER = /^[A-Z][A-Za-z0-9_]*$/;

/** The query for these options: only what differs from the defaults. */
export function liveSearch(options: LiveLinkOptions): URLSearchParams {
    const q = new URLSearchParams();
    if (options.framework !== 'html') q.set('framework', options.framework);
    if (options.reactWith !== 'element') q.set('with', options.reactWith);
    if (options.form !== 'player') q.set('form', options.form);
    if (options.load !== 'url') q.set('load', options.load);
    if (!options.cdn) q.set('cdn', '0');
    if (options.folder !== 'conversations') q.set('folder', options.folder);
    if (options.name !== defaultName(options.form) && IDENTIFIER.test(options.name)) q.set('name', options.name);
    if (options.session.trim()) q.set('session', options.session.trim());
    const p = options.props;
    if (p.title) q.set('title', p.title);
    if (p.rows !== undefined && p.rows !== 18) q.set('rows', String(p.rows));
    if (p.theme && p.theme !== 'dark') q.set('theme', p.theme);
    if (p.dir && p.dir !== 'ltr') q.set('dir', p.dir);
    if (p.history !== undefined && p.history !== defaultHistory(options.form)) q.set('history', String(p.history));
    if (p.speed !== undefined && p.speed !== 1) q.set('speed', String(p.speed));
    if (p.startAt) q.set('startAt', String(p.startAt));
    for (const [key, initial] of Object.entries(FLAGS) as [keyof typeof FLAGS, boolean][]) {
        const value = p[key];
        if (value !== undefined && value !== initial) q.set(key, value ? '1' : '0');
    }
    return q;
}

/** The live code preview's address for these options. */
export const liveLink = (options: LiveLinkOptions): string => {
    const search = liveSearch(options).toString();
    return search ? `${LIVE_PREVIEW_URL}?${search}` : LIVE_PREVIEW_URL;
};
