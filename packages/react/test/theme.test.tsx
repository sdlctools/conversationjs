import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { THEMES, TERMINAL_METRICS, themeCssVariables, solidColor } from '@conversationjs/core';

// styles.css declares the themes as custom properties; core holds them as data. They must not drift apart.
const css = readFileSync(resolve(__dirname, '../src/styles.css'), 'utf8');
const block = (selector: string): Record<string, string> => {
    // A rule at the start of a line (the header comment shows an example rule, indented).
    const m = css.match(new RegExp(`^${selector.replace('.', '\\.')}\\s*\\{([^}]*)\\}`, 'm'));
    if (!m) throw new Error(`no ${selector} block in styles.css`);
    const out: Record<string, string> = {};
    for (const [, name, value] of m[1]!.matchAll(/(--cvj-[a-z-]+)\s*:\s*([^;]+);/g)) out[name!] = value!.trim();
    return out;
};

describe('themes: core data = styles.css', () => {
    for (const theme of Object.values(THEMES)) {
        it(`${theme.name}: every --cvj-* custom property`, () => {
            expect(block(`.cvj-theme-${theme.name}`)).toEqual(themeCssVariables(theme));
        });
        it(`${theme.name}: color-scheme`, () => {
            expect(css).toMatch(new RegExp(`\\.cvj-theme-${theme.name}\\s*\\{[^}]*color-scheme:\\s*${theme.colorScheme};`));
        });
    }
    it('the shared metrics: font, size, line height, radius', () => {
        expect(block('.cvj-terminal')).toEqual({
            '--cvj-font': TERMINAL_METRICS.fontFamily,
            '--cvj-font-size': `${TERMINAL_METRICS.fontSize}px`,
            '--cvj-line-height': String(TERMINAL_METRICS.lineHeight),
            '--cvj-radius': `${TERMINAL_METRICS.radius}px`,
        });
    });
});

describe('solidColor', () => {
    it('reads hex colours', () => {
        expect(solidColor('#1a1a1f')).toEqual([26, 26, 31]);
        expect(solidColor('#fff')).toEqual([255, 255, 255]);
    });
    it('lays a translucent colour over a background', () => {
        expect(solidColor(THEMES.dark.colors.addBg, THEMES.dark.colors.bg)).toEqual([34, 52, 42]);
    });
});
