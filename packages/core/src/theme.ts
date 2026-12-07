/*
  The terminal's themes, as data: the one source for the DOM `Terminal` (whose `styles.css` declares the same values
  as `--cvj-*` custom properties, checked by a test) and for anything that draws without CSS (the GIF export, in a
  Worker or in Node).

  Colours are CSS colours: `#rrggbb`, or `rgba(r, g, b, a)` for the translucent diff bands, which are laid over
  `bg`.
*/

export interface ThemeColors {
    /** The screen. */
    bg: string;
    /** The window's title bar. */
    titlebarBg: string;
    /** Text. */
    fg: string;
    /** Secondary text: results, gutters, the done line. */
    dim: string;
    /** The window's edge, the prompt box's border. */
    border: string;
    /** The working status line. */
    accent: string;
    /** The bright band of the working verb's shimmer. */
    accentLight: string;
    /** A finished tool call's bullet; added lines' signs. */
    success: string;
    /** Errors; removed lines' signs. */
    error: string;
    /** The band behind the user's prompt. */
    promptBg: string;
    /** The band behind an added line (translucent, over `bg`). */
    addBg: string;
    /** The band behind a removed line (translucent, over `bg`). */
    delBg: string;
    /** Inline code. */
    code: string;
    /** Behind a search match (translucent, over `bg`). */
    matchBg: string;
    /** Behind the search match the reader is on, and its text. */
    matchCurrentBg: string;
    matchCurrentFg: string;
}

export interface Theme {
    name: 'dark' | 'light';
    colors: ThemeColors;
    /** The window's drop shadow (CSS only; a GIF has no shadow). */
    shadow: string;
    colorScheme: 'dark' | 'light';
}

export const THEMES = {
    dark: {
        name: 'dark',
        colors: {
            bg: '#1a1a1f',
            titlebarBg: '#222228',
            fg: '#e8e6e3',
            dim: '#8e8c88',
            border: '#34343c',
            accent: '#d77757',
            accentLight: '#ffd9c7',
            success: '#4eba65',
            error: '#ff6b80',
            promptBg: '#2c2c33',
            addBg: 'rgba(78, 186, 101, 0.16)',
            delBg: 'rgba(255, 107, 128, 0.16)',
            code: '#b1b9f9',
            matchBg: 'rgba(240, 180, 76, 0.3)',
            matchCurrentBg: '#f0b44c',
            matchCurrentFg: '#1a1a1f',
        },
        shadow: '0 18px 50px -12px rgba(0, 0, 0, 0.55)',
        colorScheme: 'dark',
    },
    light: {
        name: 'light',
        colors: {
            bg: '#ffffff',
            titlebarBg: '#f6f5f3',
            fg: '#1f1e1c',
            dim: '#6f6c67',
            border: '#e2e0dc',
            accent: '#c15f3c',
            accentLight: '#f3b79f',
            success: '#2c8a43',
            error: '#c4283f',
            promptBg: '#f0efec',
            addBg: 'rgba(44, 138, 67, 0.12)',
            delBg: 'rgba(196, 40, 63, 0.1)',
            code: '#5a4fcf',
            matchBg: 'rgba(240, 170, 40, 0.3)',
            matchCurrentBg: '#e8932a',
            matchCurrentFg: '#1f1e1c',
        },
        shadow: '0 18px 40px -16px rgba(30, 25, 20, 0.25)',
        colorScheme: 'light',
    },
} as const satisfies Record<'dark' | 'light', Theme>;

/** The terminal's type and shape, shared by every theme. */
export const TERMINAL_METRICS = {
    /** The CSS font stack (the DOM's choice; an export bundles its own fonts). */
    fontFamily: "ui-monospace, 'JetBrains Mono', 'SF Mono', 'Cascadia Code', Menlo, Consolas, 'Liberation Mono', monospace",
    /** px. */
    fontSize: 13,
    /** A row's height, in ems. */
    lineHeight: 1.55,
    /** The window's corner radius, px. */
    radius: 12,
} as const;

/** `ThemeColors` key → its CSS custom property. */
export const cssVariableName = (key: keyof ThemeColors): string => `--cvj-${key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)}`;

/** A theme as the custom properties `styles.css` declares for it (`--cvj-bg`, …, `--cvj-shadow`). */
export const themeCssVariables = (theme: Theme): Record<string, string> => {
    const vars: Record<string, string> = {};
    for (const key of Object.keys(theme.colors) as (keyof ThemeColors)[]) vars[cssVariableName(key)] = theme.colors[key];
    vars['--cvj-shadow'] = theme.shadow;
    return vars;
};

/** A colour as `[r, g, b]` (0–255), a translucent one laid over `over` (default: the theme's background). */
export const solidColor = (color: string, over = '#000000'): [number, number, number] => {
    const hex = (s: string): [number, number, number] => {
        const h = s.slice(1);
        const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h;
        return [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16)) as [number, number, number];
    };
    if (color.startsWith('#')) return hex(color);
    const m = color.match(/rgba?\(([^)]+)\)/);
    if (!m) throw new Error(`Unsupported colour: ${color}`);
    const [r, g, b, a = 1] = m[1]!.split(',').map((v) => Number(v.trim()));
    const base = solidColor(over);
    return [r!, g!, b!].map((c, i) => Math.round(base[i]! * (1 - a) + c * a)) as [number, number, number];
};
