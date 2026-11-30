import { PLAYER_DEFAULTS, type HistoryMode } from '@conversationjs/core';
import { TERMINAL_DEFAULTS, TRANSCRIPT_PLAYER_DEFAULTS, TRANSCRIPT_PLAYER_HOOK_DEFAULTS } from '../defaults';
import { conditionalGroup, group, hardline, ifBreak, indent, join, line, print, softline, type Doc } from './layout';

/*
  @conversationjs/react/code — the React code that shows a session as a terminal, for a "get the code" page.

    import { reactCode } from '@conversationjs/react/code';
    const { code } = reactCode({ form: 'player', load: 'url', log: '/conversations/<uuid>.jsonl', props: { theme: 'light' } });

  Pure string building: no React, nothing from the DOM, so it runs anywhere. The code imports
  `@conversationjs/react`, writes only the props that differ from the components' defaults, and is laid out as
  Prettier lays it out with its defaults (docs/design/react-code.md).
*/

/** `player`: one `TranscriptPlayer`. `hook`: `useTranscriptPlayer` and a `Terminal`, with your own buttons. `live`: a session read live from `@conversationjs/server`. */
export type CodeForm = 'player' | 'hook' | 'live';

/** `url`: `fromUrl()`, the log served by the site (its `public/` folder). `import`: the log bundled, `import log from '…?raw'` (Vite). */
export type LogLoading = 'url' | 'import';

/** The props the generator writes: the `Terminal`'s and the player's that a page can offer as options. */
export interface CodeProps {
    title?: string;
    theme?: 'dark' | 'light';
    rows?: number;
    dir?: 'ltr' | 'rtl' | 'auto';
    chrome?: boolean;
    scrollback?: boolean;
    showTokens?: boolean;
    expandable?: boolean;
    label?: string;
    speed?: number;
    loop?: boolean;
    autoPlay?: boolean;
    history?: HistoryMode;
    showThinking?: boolean;
    reducedMotion?: 'respect' | 'ignore';
    /** Where the replay starts, in ms of playback. */
    startAt?: number;
    /** A restart button beside play/pause. */
    showRestart?: boolean;
    /** A seek bar and the time in the title bar (in the hook form, a range input of your own). */
    showSeekBar?: boolean;
}

export interface ReactCodeOptions {
    /** Default `'player'`. */
    form?: CodeForm;
    /** How the log is loaded (`player` and `hook`); default `'url'`. */
    load?: LogLoading;
    /**
     * Where the log is: for `url` a URL on the site (default `/conversations/session.jsonl`), for `import` a path from
     * the component's file (default `./conversations/session.jsonl`).
     */
    log?: string;
    /** `live`: the session to show (its id, the log's file name without `.jsonl`); default the newest. */
    session?: string;
    /** `live`: the server's WebSocket (default `/__conversationjs/v1/ws`, the Vite plugin's). */
    server?: string;
    props?: CodeProps;
    /** The component's name (default `SessionReplay`, or `LiveSession` for `live`). */
    name?: string;
}

export interface ReactCode {
    /** The component, a `.tsx` file. */
    code: string;
    /** The file's name, from the component's. */
    fileName: string;
    /** The command that installs what the code imports. */
    install: string;
    /** Where the log goes, or null when there is no file to place (`live`). */
    logFile: { path: string; relativeTo: 'public' | 'component' } | null;
}

export const DEFAULT_LIVE_SERVER = '/__conversationjs/v1/ws';
/** A live session starts at its last turn unless asked otherwise (the whole history would replay first). */
const LIVE_HISTORY = 1;

// --- values as code ----------------------------------------------------------------------------------------------

const ESCAPES: Record<string, string> = { '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\u2028': '\\u2028', '\u2029': '\\u2029' };

/** A JavaScript string literal, quoted as Prettier quotes it: double quotes unless the text has more of them than single ones. */
export const jsString = (text: string): string => {
    const doubles = (text.match(/"/g) ?? []).length;
    const singles = (text.match(/'/g) ?? []).length;
    const quote = doubles > singles ? "'" : '"';
    const body = text.replace(/[\\\n\r\t\u2028\u2029"']|[\u0000-\u001f]/g, (char) => {
        if (char === quote) return `\\${char}`;
        if (char === '"' || char === "'") return char;
        return ESCAPES[char] ?? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;
    });
    return `${quote}${body}${quote}`;
};

/** A JSX attribute: `name`, `name="text"` or `name={value}`. */
const jsxAttribute = (name: string, value: string | number | boolean): string => {
    if (value === true) return name;
    if (typeof value !== 'string') return `${name}={${value}}`;
    // A JSX string can't escape anything and reads `&…;` as an entity: anything a string can't hold goes in braces.
    if (/[&\\\n\r\t\u2028\u2029]|[\u0000-\u001f]/.test(value) || (value.includes('"') && value.includes("'"))) return `${name}={${jsString(value)}}`;
    return value.includes('"') ? `${name}='${value}'` : `${name}="${value}"`;
};

const jsValue = (value: string | number | boolean): string => (typeof value === 'string' ? jsString(value) : String(value));

// --- the shapes of code ------------------------------------------------------------------------------------------

const importNamed = (names: readonly string[], from: string): Doc =>
    group(['import {', indent([line, join([',', line], names)]), ifBreak(','), line, '} from ', jsString(from), ';']);

const objectLiteral = (entries: readonly (readonly [string, string])[]): Doc =>
    group([
        '{',
        indent([
            line,
            join(
                [',', line],
                entries.map(([key, value]) => `${key}: ${value}`),
            ),
        ]),
        ifBreak(','),
        line,
        '}',
    ]);

/** A call, its arguments laid out as Prettier does, an object last argument hugged when the others fit. */
const call = (callee: string, args: readonly Doc[]): Doc => {
    if (args.length === 0) return `${callee}()`;
    const brokenOut = group(['(', indent([softline, join([',', line], args)]), ifBreak(','), softline, ')'], true);
    const last = args.at(-1)!;
    const huggable = typeof last !== 'string' && !Array.isArray(last) && (last as { kind?: string }).kind === 'group';
    if (!huggable) return [callee, group(['(', indent([softline, join([',', line], args)]), ifBreak(','), softline, ')'])];
    const flat = ['(', join(', ', args), ')'];
    const hugged = ['(', join(', ', [...args.slice(0, -1), group(last, true)]), ')'];
    return [callee, conditionalGroup([flat, hugged, brokenOut])];
};

interface Element {
    name: string;
    attributes: readonly string[];
    children?: readonly (Element | string)[];
}

/** A JSX element. With children, it breaks when it holds elements or has more than one attribute (as Prettier does). */
const jsx = (element: Element): Doc => {
    const attributes = element.attributes.map((attribute) => [line, attribute]);
    if (!element.children?.length) return group(['<', element.name, indent(attributes), line, '/>']);
    const open = group(['<', element.name, indent(attributes), softline, '>']);
    const children = element.children.map((child) => (typeof child === 'string' ? child : jsx(child)));
    const forced = element.attributes.length > 1 || element.children.some((child) => typeof child !== 'string');
    return group([open, indent([forced ? hardline : softline, join(hardline, children)]), forced ? hardline : softline, '</', element.name, '>']);
};

/** `return <… />;`, the element in parentheses when it takes more than a line. */
const returnJsx = (element: Doc): Doc => ['return ', group([ifBreak('('), indent([softline, element]), softline, ifBreak(')')]), ';'];

const fragment = (children: readonly Element[]): Element => ({ name: '', attributes: [], children });

const functionComponent = (name: string, body: readonly Doc[]): Doc => [
    `export default function ${name}() {`,
    indent([hardline, join(hardline, body)]),
    hardline,
    '}',
];

// --- the props ---------------------------------------------------------------------------------------------------

/** The `Terminal`'s props that differ from its defaults, in a fixed order. */
const terminalProps = (props: CodeProps): [string, string | number | boolean][] => {
    const out: [string, string | number | boolean][] = [];
    if (props.title) out.push(['title', props.title]);
    for (const key of ['theme', 'rows', 'dir', 'chrome', 'scrollback', 'showTokens', 'expandable', 'label'] as const) {
        const value = props[key];
        if (value !== undefined && value !== TERMINAL_DEFAULTS[key]) out.push([key, value]);
    }
    return out;
};

/** The player's options that differ from the defaults; `history` against the form's own default. */
const playerProps = (props: CodeProps, form: CodeForm): [string, string | number | boolean][] => {
    const out: [string, string | number | boolean][] = [];
    const defaults = { ...PLAYER_DEFAULTS, ...TRANSCRIPT_PLAYER_HOOK_DEFAULTS };
    for (const key of ['startAt', 'speed', 'loop', 'autoPlay', 'showThinking', 'reducedMotion'] as const) {
        const value = props[key];
        if (value !== undefined && value !== defaults[key]) out.push([key, value]);
    }
    const history = props.history ?? (form === 'live' ? LIVE_HISTORY : undefined);
    if (history !== undefined && history !== PLAYER_DEFAULTS.history) out.splice(0, 0, ['history', history]);
    return out;
};

// --- the forms ---------------------------------------------------------------------------------------------------

const REDACT_NOTE = 'mask secrets before publishing it: npx conversationjs-redact';

/** Where the log is and how the code reads it: the imports it needs and the source expression. */
const logSource = (load: LogLoading, log: string): { named: string[]; preamble: Doc[]; source: string; file: ReactCode['logFile'] } => {
    if (load === 'import') {
        const path = log.endsWith('?raw') ? log : `${log}?raw`;
        return {
            named: [],
            preamble: [`// The log, bundled (Vite's ?raw); ${REDACT_NOTE}`, `import log from ${jsString(path)};`],
            source: 'log',
            file: { path: path.replace(/\?raw$/, '').replace(/^\.\//, ''), relativeTo: 'component' },
        };
    }
    const fromSite = log.startsWith('/');
    return {
        named: ['fromUrl'],
        preamble: [`// ${fromSite ? `public${log}` : log} on your site; ${REDACT_NOTE}`, ['const source = ', call('fromUrl', [jsString(log)]), ';']],
        source: 'source',
        file: { path: fromSite ? log.slice(1) : log, relativeTo: 'public' },
    };
};

const attributes = (entries: readonly [string, string | number | boolean][]) => entries.map(([key, value]) => jsxAttribute(key, value));

const file = (imports: readonly Doc[], preamble: readonly Doc[], component: Doc): string => {
    const sections: Doc[] = [join(hardline, imports)];
    if (preamble.length) sections.push(join(hardline, preamble));
    sections.push(component);
    return print([join([hardline, hardline], sections), hardline]);
};

const STYLES = 'import "@conversationjs/react/styles.css";';

/** The React code that shows a session as a terminal: `TranscriptPlayer`, `useTranscriptPlayer` + `Terminal`, or a live session. */
export function reactCode(options: ReactCodeOptions = {}): ReactCode {
    const form = options.form ?? 'player';
    const props = options.props ?? {};
    const name = options.name ?? (form === 'live' ? 'LiveSession' : 'SessionReplay');
    const terminal = terminalProps(props);
    const player = playerProps(props, form);
    const restart = props.showRestart !== undefined && props.showRestart !== TRANSCRIPT_PLAYER_DEFAULTS.showRestart;
    const seekBar = props.showSeekBar !== undefined && props.showSeekBar !== TRANSCRIPT_PLAYER_DEFAULTS.showSeekBar;
    /** TranscriptPlayer's own buttons and bar. */
    const flags = [...(seekBar ? ['showSeekBar'] : []), ...(restart ? ['showRestart'] : [])];
    const install = 'npm install @conversationjs/react';

    if (form === 'live') {
        const server = options.server ?? DEFAULT_LIVE_SERVER;
        const named = options.session
            ? ['TranscriptPlayer', 'useLiveSession', 'useTranscriptClient']
            : ['TranscriptPlayer', 'useLiveSession', 'useLiveSessions', 'useTranscriptClient'];
        const body: Doc[] = [['const client = ', call('useTranscriptClient', [jsString(server)]), ';']];
        if (options.session) body.push(['const source = ', call('useLiveSession', ['client', jsString(options.session)]), ';']);
        else body.push('const { sessions } = useLiveSessions(client);', 'const source = useLiveSession(client, sessions[0]?.id);');
        body.push(
            returnJsx(
                jsx({
                    name: 'TranscriptPlayer',
                    attributes: ['source={source}', ...attributes([...terminal, ...player]), ...flags],
                }),
            ),
        );
        const code = file(
            [importNamed(named, '@conversationjs/react'), STYLES],
            [`// Sessions come from @conversationjs/server: npx conversationjs serve, or conversationsVitePlugin() in development.`],
            functionComponent(name, body),
        );
        return { code, fileName: `${name}.tsx`, install, logFile: null };
    }

    const {
        named,
        preamble,
        source,
        file: logFile,
    } = logSource(options.load ?? 'url', options.log ?? (options.load === 'import' ? './conversations/session.jsonl' : '/conversations/session.jsonl'));
    let body: Doc[];
    let componentImports: string[];
    if (form === 'player') {
        componentImports = ['TranscriptPlayer'];
        body = [
            returnJsx(
                jsx({
                    name: 'TranscriptPlayer',
                    attributes: [`source={${source}}`, ...attributes([...terminal, ...player]), ...flags],
                }),
            ),
        ];
    } else {
        componentImports = ['Terminal', 'useTranscriptPlayer'];
        const args: Doc[] = [source];
        if (player.length) args.push(objectLiteral(player.map(([key, value]) => [key, jsValue(value)] as const)));
        const button = (onClick: string, label: string): Element => ({
            name: 'button',
            attributes: ['type="button"', `onClick={${onClick}}`],
            children: [label],
        });
        body = [
            ['const player = ', call('useTranscriptPlayer', args), ';'],
            returnJsx(
                jsx(
                    fragment([
                        { name: 'Terminal', attributes: ['frame={player.frame}', ...attributes(terminal)] },
                        button('player.toggle', '{player.playing ? "Pause" : "Play"}'),
                        ...(restart ? [button('player.restart', 'Restart')] : []),
                        ...(seekBar
                            ? [
                                  {
                                      name: 'input',
                                      attributes: [
                                          'type="range"',
                                          'aria-label="Position"',
                                          'min={0}',
                                          'max={player.duration}',
                                          'value={player.position}',
                                          'onChange={(e) => player.seek(Number(e.target.value))}',
                                      ],
                                  },
                              ]
                            : []),
                    ]),
                ),
            ),
        ];
    }
    const code = file([importNamed([...componentImports, ...named], '@conversationjs/react'), STYLES], preamble, functionComponent(name, body));
    return { code, fileName: `${name}.tsx`, install, logFile };
}
