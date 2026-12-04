import { seriesSlots } from './series';
import type { ThemeDefinition } from './types';

/**
 * **The site's theme**: the boilerplate's theme format (`types.ts`) in conversationjs's own colours, those of
 * `app.css` (a near-black page with Claude's orange in dark, a warm off-white in light). The light scheme's orange is
 * darkened to hold 4.5:1 as text on the page; the series are the default theme's.
 */
export const conversationjsTheme: ThemeDefinition = {
    id: 'conversationjs',
    labelKey: 'settings.appearance.themes.conversationjs',
    light: {
        contrastThreshold: 4.5,
        primary: { main: '#a9512f' },
        error: { main: '#c4302b' },
        warning: { main: '#a34d02' },
        info: { main: '#0273b1' },
        background: {
            default: '#f5f3ef',
            paper: '#ffffff',
            translucent: 'rgba(245, 243, 239, 0.85)',
            sunken: '#ebe8e3',
        },
        text: { primary: '#1f1e1c', secondary: '#6a6762' },
        divider: '#e2e0dc',
        focusRing: '#a9512f',
        controlBorder: '#8d8a84',
        series: seriesSlots(['#2a78d6', '#e05e29', '#009a69', '#b67b06', '#ce648d', '#008300', '#4a3aa7', '#e34948']),
    },
    dark: {
        contrastThreshold: 4.5,
        primary: { main: '#d77757' },
        background: {
            default: '#111114',
            paper: '#1a1a1f',
            translucent: 'rgba(17, 17, 20, 0.85)',
            sunken: '#16161a',
        },
        text: { primary: '#ececea', secondary: '#9a978f' },
        divider: '#2e2e35',
        focusRing: '#d77757',
        controlBorder: '#6b6964',
        series: seriesSlots(['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767']),
    },
    focusRingWidth: 2,
    typography: {
        fontFamily: ['system-ui', '-apple-system', '"Segoe UI"', 'sans-serif'].join(', '),
        h1: { fontSize: 'clamp(28px, 4vw, 40px)', lineHeight: 1.1, letterSpacing: '-0.03em', fontWeight: 800 },
        h2: { fontSize: 24, letterSpacing: '-0.02em', fontWeight: 800 },
        h3: { fontSize: 19, letterSpacing: '-0.02em', fontWeight: 700 },
        button: { fontWeight: 600, textTransform: 'none' },
    },
    shape: { borderRadius: 8 },
    components: {
        buttonRadius: 8,
        outlinedButtonBorder: null,
        selectedRow: { radius: 8, rest: 0.16, hover: 0.24, accent: 0 },
        linkUnderline: 'hover',
        chipFontWeight: null,
    },
};
