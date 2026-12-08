import { PLAYER_DEFAULTS, type HistoryMode } from '@conversationjs/core';
import {
    commentText,
    functionComponent,
    group,
    hardline,
    indent,
    join,
    jsString,
    jsx,
    jsxAttribute,
    line,
    print,
    returnJsx,
    softline,
    type Doc,
} from '@conversationjs/core/code-layout';
import { TERMINAL_VIEW_DEFAULTS } from '../render/terminal-view';

/*
  @conversationjs/element/code — the code that shows a session with <conversation-player>, in plain HTML, React 19,
  Vue, Angular or Svelte, for a "get the code" page (React's own components: @conversationjs/react/code).

    import { elementCode } from '@conversationjs/element/code';
    const { code } = elementCode({ framework: 'vue', log: '/conversations/<uuid>.jsonl', props: { theme: 'light' } });

  Pure string building. Only the options that differ from the defaults are written (the React components' defaults:
  a test keeps them equal), and the code is laid out as Prettier lays it out with its defaults.
*/

/** `react`: React 19 and later, which passes properties and events to a custom element (docs/design/react-element.md). */
export type ElementFramework = 'html' | 'react' | 'vue' | 'angular' | 'svelte';

/** The options a page offers: the same names as @conversationjs/react/code's CodeProps. */
export interface ElementCodeProps {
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
    startAt?: number;
    showRestart?: boolean;
    /** A ⋯ button beside play/pause that opens the controls (search). */
    showControls?: boolean;
}

export interface ElementCodeOptions {
    /** Default `'html'`. */
    framework?: ElementFramework;
    /** The log's URL on the site (default `/conversations/session.jsonl`); ignored with `live`. */
    log?: string;
    /** A live session from @conversationjs/server instead of a log: its WebSocket, and the session (default the newest). */
    live?: { server?: string; session?: string };
    props?: ElementCodeProps;
    /** The component's name, PascalCase (default `SessionReplay`, or `LiveSession` live); not for HTML. */
    name?: string;
    /** HTML: load the element from jsDelivr (default true), or import it from npm in a module script. */
    cdn?: boolean;
}

export interface ElementCode {
    code: string;
    fileName: string;
    /** How to get the element: an npm install, or nothing for the CDN. */
    install: string | null;
    /** Where the log goes, or null for a live session. */
    logFile: { path: string; relativeTo: 'public' } | null;
    /** What the framework needs told once, if anything (Vue: that the tag is a custom element). */
    setup: { file: string; code: string } | null;
}

/** The element's defaults: the React components'. */
export const ELEMENT_DEFAULTS = {
    ...TERMINAL_VIEW_DEFAULTS,
    speed: PLAYER_DEFAULTS.speed,
    loop: PLAYER_DEFAULTS.loop,
    history: PLAYER_DEFAULTS.history,
    showThinking: PLAYER_DEFAULTS.showThinking,
    autoPlay: true,
    reducedMotion: 'respect',
    startAt: 0,
    showRestart: false,
    showControls: false,
} as const;

/** The version a script tag asks jsDelivr for: this release line (a test keeps it equal to package.json's). */
export const CDN_VERSION = '0.1';
export const CDN_URL = `https://cdn.jsdelivr.net/npm/@conversationjs/element@${CDN_VERSION}/+esm`;
export const DEFAULT_LIVE_SERVER = '/__conversationjs/v1/ws';
const TAG = 'conversation-player';
const REDACT_NOTE = 'mask secrets before publishing it: npx conversationjs-redact';

// --- values as code ----------------------------------------------------------------------------------------------

/**
 * An attribute as markup. `&` and `<` are written as entities everywhere. Where a template reads braces as code:
 * Svelte's `{…}` become entities; Angular interpolates `{{…}}` even after decoding entities, so a value holding `{{`
 * is bound as a string literal instead (`[attr.name]="'…'"`). Quoted as Prettier quotes it.
 */
const attribute = (name: string, value: string | number | boolean, framework: ElementFramework): string => {
    // React: JSX, where a number or a boolean is a value in braces (React 19 sets it as the property).
    if (framework === 'react') return jsxAttribute(name, value);
    if (value === true) return name;
    value = String(value);
    if (framework === 'angular' && value.includes('{{')) {
        const literal = `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;
        return `[attr.${name}]="${literal.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;')}"`;
    }
    let text = value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '&#10;');
    if (framework === 'svelte') {
        // Svelte's Prettier plugin writes every attribute in double quotes, so a `"` is always an entity there.
        text = text.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');
        return `${name}="${text.replace(/"/g, '&quot;')}"`;
    }
    const doubles = (text.match(/"/g) ?? []).length;
    const singles = (text.match(/'/g) ?? []).length;
    if (doubles > singles) return `${name}='${text.replace(/'/g, '&apos;')}'`;
    return `${name}="${text.replace(/"/g, '&quot;')}"`;
};

/** Text inside a JavaScript template literal (Angular's `template: `…``): as written, once evaluated. */
const inTemplateLiteral = (text: string): string => text.replace(/\\/g, '\\\\').replace(/`/g, '\\`').replace(/\$\{/g, '\\${');

/** The options a preview needs for `elementAttributes`: where the log is, or the live session, and the props. */
export type ElementAttributesOptions = Pick<ElementCodeOptions, 'log' | 'live' | 'props'>;

/**
 * The element's attributes for these options, in a fixed order, only what differs from the defaults. Numbers stay
 * numbers, and `autoplay`, a property, a boolean, for React; the markup writes them as text.
 */
function attributeValues(options: ElementAttributesOptions, framework: ElementFramework): [string, string | number | boolean][] {
    const props = options.props ?? {};
    const live = options.live;
    const out: [string, string | number | boolean][] = [];
    if (live) {
        out.push(['server', live.server ?? DEFAULT_LIVE_SERVER]);
        if (live.session) out.push(['session', live.session]);
    } else out.push(['src', options.log ?? '/conversations/session.jsonl']);
    if (props.title) out.push(['window-title', props.title]);
    const differs = <K extends keyof typeof ELEMENT_DEFAULTS & keyof ElementCodeProps>(key: K) =>
        props[key] !== undefined && props[key] !== ELEMENT_DEFAULTS[key];
    if (differs('theme')) out.push(['theme', props.theme!]);
    if (differs('rows')) out.push(['rows', props.rows!]);
    if (differs('dir')) out.push(['dir', props.dir!]);
    for (const [key, name] of [
        ['chrome', 'chrome'],
        ['scrollback', 'scrollback'],
        ['showTokens', 'show-tokens'],
    ] as const)
        if (differs(key)) out.push([name, 'false']);
    if (differs('expandable')) out.push(['expandable', 'false']);
    if (props.label && differs('label')) out.push(['label', props.label]);
    // A live session starts at its last turn unless asked otherwise (the whole history would replay first).
    const history = props.history ?? (live ? 1 : undefined);
    if (history !== undefined && history !== ELEMENT_DEFAULTS.history) out.push(['history', history]);
    if (differs('startAt')) out.push(['start-at', props.startAt!]);
    if (differs('speed')) out.push(['speed', props.speed!]);
    if (differs('loop')) out.push(['loop', true]);
    if (differs('autoPlay')) out.push(['autoplay', framework === 'react' ? false : 'false']);
    if (differs('showThinking')) out.push(['show-thinking', true]);
    if (differs('reducedMotion')) out.push(['reduced-motion', 'ignore']);
    if (differs('showRestart')) out.push(['show-restart', true]);
    if (differs('showControls')) out.push(['show-controls', true]);
    return out;
}

/**
 * The attributes `<conversation-player>` gets for these options, as plain HTML writes them, only what differs from the
 * defaults: what `elementCode()` writes. For a page that sets them on an element of its own, a preview beside the
 * code, so the two can't drift. A value of `true` is an attribute present with no value.
 */
export function elementAttributes(options: ElementAttributesOptions = {}): [string, string | true][] {
    return attributeValues(options, 'html').map(([name, value]) => [name, value === true ? true : String(value)]);
}

/** The element's attributes as the framework's markup writes them. */
function attributes(options: ElementCodeOptions, framework: ElementFramework): string[] {
    const markup = attributeValues(options, framework).map(([name, value]) => attribute(name, value, framework));
    return framework === 'angular' ? markup.map(inTemplateLiteral) : markup;
}

/**
 * `<tag a b></tag>`, its attributes one per line when it doesn't fit, as Prettier lays out markup. Svelte's plugin
 * first keeps the attributes on the tag's line and moves only the `>` down (the attributes are a group of their own).
 */
const element = (tag: string, attrs: readonly string[], framework: ElementFramework = 'html'): Doc => {
    const list = attrs.map((a) => [line, a]);
    return group(['<', tag, indent(framework === 'svelte' ? group(list) : list), softline, `></${tag}>`]);
};

const kebab = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

// --- the frameworks ----------------------------------------------------------------------------------------------

/** The code that shows a session with `<conversation-player>`: plain HTML, React 19, Vue, Angular or Svelte. */
export function elementCode(options: ElementCodeOptions = {}): ElementCode {
    const framework = options.framework ?? 'html';
    const live = Boolean(options.live);
    const name = options.name ?? (live ? 'LiveSession' : 'SessionReplay');
    const log = options.log ?? '/conversations/session.jsonl';
    const logFile = live ? null : { path: log.replace(/^\//, ''), relativeTo: 'public' as const };
    const note = live
        ? 'Sessions come from @conversationjs/server: npx conversationjs serve, or conversationsVitePlugin() in development.'
        : `${commentText(log.startsWith('/') ? `public${log}` : log)} on your site; ${REDACT_NOTE}`;
    const player = element(TAG, attributes(options, framework), framework);
    const importLine = 'import "@conversationjs/element";';
    const install = 'npm install @conversationjs/element';

    if (framework === 'html') {
        const cdn = options.cdn ?? true;
        const script = cdn
            ? element('script', ['type="module"', `src="${CDN_URL}"`])
            : ['<script type="module">', indent([hardline, importLine]), hardline, '</script>'];
        const code = print([join(hardline, [`<!-- ${note} -->`, script, '', player]), hardline]);
        return { code, fileName: `${kebab(name)}.html`, install: cdn ? null : install, logFile, setup: null };
    }
    if (framework === 'react') {
        // The JSX declaration comes with the import (@conversationjs/element/react): nothing else to set up.
        const tag = jsx({ name: TAG, attributes: attributes(options, framework) });
        const code = print([
            join([hardline, hardline], ['import "@conversationjs/element/react";', `// ${note}`, functionComponent(name, [returnJsx(tag)])]),
            hardline,
        ]);
        return { code, fileName: `${name}.tsx`, install, logFile, setup: null };
    }
    if (framework === 'vue') {
        const code = print([
            join(hardline, ['<script setup lang="ts">', `// ${note}`, importLine, '</script>', '', '<template>']),
            indent([hardline, player]),
            hardline,
            '</template>',
            hardline,
        ]);
        return {
            code,
            fileName: `${name}.vue`,
            install,
            logFile,
            setup: {
                file: 'vite.config.ts',
                code: print([
                    '// Tell Vue that <conversation-player> is a custom element, not a Vue component:',
                    hardline,
                    'vue({',
                    indent([hardline, 'template: {', indent([hardline, `compilerOptions: { isCustomElement: (tag) => tag === "${TAG}" },`]), hardline, '},']),
                    hardline,
                    '});',
                    hardline,
                ]),
            },
        };
    }
    if (framework === 'svelte') {
        const code = print([
            '<script lang="ts">',
            indent([hardline, `// ${note}`, hardline, importLine]),
            hardline,
            '</script>',
            hardline,
            hardline,
            player,
            hardline,
        ]);
        return { code, fileName: `${name}.svelte`, install, logFile, setup: null };
    }
    // Angular: a standalone component; CUSTOM_ELEMENTS_SCHEMA lets its template use the element.
    const component = [
        '@Component({',
        indent([
            hardline,
            `selector: ${jsString(`app-${kebab(name)}`)},`,
            hardline,
            'schemas: [CUSTOM_ELEMENTS_SCHEMA],',
            hardline,
            ['template: `', player, '`,'],
        ]),
        hardline,
        '})',
        hardline,
        `export class ${name}Component {}`,
    ];
    const code = print([
        join(hardline, ['import { Component, CUSTOM_ELEMENTS_SCHEMA } from "@angular/core";', importLine, '', `// ${note}`, component]),
        hardline,
    ]);
    return { code, fileName: `${kebab(name)}.component.ts`, install, logFile, setup: null };
}
