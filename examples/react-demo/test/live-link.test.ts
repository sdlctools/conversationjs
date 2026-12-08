import { describe, expect, it } from 'vitest';
import { liveLink, liveSearch, type LiveLinkOptions } from '../src/code/liveLink';

/*
  Get the code's half of the link's contract with the live code preview (docs/design/live-code-preview.md, "The
  link"); the app's half, conversationjs-live-code-preview's test/options.test.ts, reads the same table.
*/

const DEFAULTS: LiveLinkOptions = {
    framework: 'html',
    reactWith: 'element',
    form: 'player',
    load: 'url',
    cdn: true,
    folder: 'conversations',
    name: 'SessionReplay',
    session: '',
    props: {},
};

describe('the link to the live code preview', () => {
    it('is the bare address for the defaults, and for options set to their defaults', () => {
        expect(liveLink(DEFAULTS)).toBe('https://play.conversationjs.dev/');
        const props = { rows: 18, theme: 'dark', dir: 'ltr', history: 'animate', speed: 1, startAt: 0, loop: false, autoPlay: true, chrome: true } as const;
        expect(liveLink({ ...DEFAULTS, props })).toBe('https://play.conversationjs.dev/');
    });

    it("writes every parameter of the design's table, in its order", () => {
        const search = liveSearch({
            framework: 'react',
            reactWith: 'component',
            form: 'hook',
            load: 'import',
            cdn: false,
            folder: 'logs/claude',
            name: 'MySession',
            session: '',
            props: {
                title: '~/app — claude',
                rows: 24,
                theme: 'light',
                dir: 'rtl',
                history: 3,
                speed: 2,
                startAt: 20_000,
                loop: true,
                chrome: false,
                scrollback: false,
                showTokens: false,
                expandable: false,
                autoPlay: false,
                showThinking: true,
                showRestart: true,
                showControls: true,
            },
        });
        expect([...search]).toEqual([
            ['framework', 'react'],
            ['with', 'component'],
            ['form', 'hook'],
            ['load', 'import'],
            ['cdn', '0'],
            ['folder', 'logs/claude'],
            ['name', 'MySession'],
            ['title', '~/app — claude'],
            ['rows', '24'],
            ['theme', 'light'],
            ['dir', 'rtl'],
            ['history', '3'],
            ['speed', '2'],
            ['startAt', '20000'],
            ['loop', '1'],
            ['chrome', '0'],
            ['scrollback', '0'],
            ['showTokens', '0'],
            ['expandable', '0'],
            ['autoPlay', '0'],
            ['showThinking', '1'],
            ['showRestart', '1'],
            ['showControls', '1'],
        ]);
    });

    it("writes the live form's session, and leaves its own defaults out", () => {
        expect(liveLink({ ...DEFAULTS, form: 'live', name: 'LiveSession', session: ' 0f3c5a2e ', props: { history: 1 } })).toBe(
            'https://play.conversationjs.dev/?form=live&session=0f3c5a2e',
        );
    });

    it('leaves out a component name that is not an identifier', () => {
        expect(liveSearch({ ...DEFAULTS, framework: 'vue', name: 'my session' }).has('name')).toBe(false);
    });
});
