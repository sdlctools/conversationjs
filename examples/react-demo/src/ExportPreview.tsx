import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { THEMES, type Frame, type Line } from '@conversationjs/react';
import {
    cellWidthOf,
    createAtlasRenderer,
    createCanvasRenderer,
    createLayout,
    frameOps,
    loadBundledFonts,
    type BundledFontName,
    type CanvasLike,
} from '@conversationjs/export';

/*
  The export page's terminal: a demo screen in Claude Code's style, drawn by the export's own renderer with the
  page's options, so it shows exactly how the GIF will look (font, size, theme, direction, size in cells, title bar).
  Drop a log on it, or click it to choose one.
*/

export interface PreviewOptions {
    renderer: 'atlas' | 'canvas';
    dir: 'ltr' | 'rtl' | 'auto';
    theme: 'dark' | 'light';
    font: BundledFontName;
    fontSize: number;
    cols: number;
    rows: number;
    chrome: boolean;
    title: string;
}

type Fonts = Awaited<ReturnType<typeof loadBundledFonts>>;
const fontsCache = new Map<BundledFontName, Promise<Fonts>>();
const fontsFor = (name: BundledFontName) => {
    let p = fontsCache.get(name);
    if (!p) fontsCache.set(name, (p = loadBundledFonts(name, async (url) => new Uint8Array(await (await fetch(url)).arrayBuffer()))));
    return p;
};
/** For the canvas renderer: the family registered with the page's fonts, once per font. */
const faces = new Map<BundledFontName, Promise<string>>();
const familyFor = (name: BundledFontName, fonts: Fonts) => {
    let p = faces.get(name);
    if (!p)
        faces.set(
            name,
            (p = (async () => {
                const family = `cvj-preview-${name}`;
                for (const [bytes, desc] of [
                    [fonts.fonts.regular, {}],
                    [fonts.fonts.bold, { weight: 'bold' }],
                    [fonts.fonts.italic, { style: 'italic' }],
                ] as const) {
                    const face = new FontFace(family, bytes as ArrayBuffer, desc);
                    await face.load();
                    document.fonts.add(face);
                }
                return family;
            })()),
        );
    return p;
};

const text = (t: string, style?: 'bold' | 'italic' | 'code' | 'dim' | 'link') => ({ text: t, ...(style ? { style } : {}) });

/**
 * The demo screen: a welcome box, then a short exchange that names the chosen log. With few rows, the less important
 * parts go first (the diff, then the tool call), so the welcome box, which says what to do, always shows.
 */
const demoFrame = (cols: number, rows: number, source: string): Frame => {
    const inner = Math.max(24, Math.min(cols - 4, 56));
    const row = (s: string) => `│ ${s.padEnd(inner - 2)} │`;
    const box: Line[] = [
        `╭${'─'.repeat(inner)}╮`,
        row('✻ Welcome to the GIF export!'),
        row(''),
        row('  Drop a session log (.jsonl) on this'),
        row('  terminal, or click it to choose one.'),
        `╰${'─'.repeat(inner)}╯`,
    ].map((t, i) => ({ kind: 'notice', spans: [text(t, i === 1 ? 'bold' : undefined)] }));
    const blank: Line = { kind: 'blank', spans: [] };
    // Groups, most important first; each with how many rows it takes (a long line wraps).
    const rowsOf = (lines: Line[]) =>
        lines.reduce((n, l) => n + Math.max(1, Math.ceil(l.spans.reduce((m, sp) => m + sp.text.length, 0) / Math.max(10, cols - 8))), 0);
    const groups: Line[][] = [
        [blank, { kind: 'prompt', first: true, spans: [text('make a GIF of my session')] }],
        [
            blank,
            {
                kind: 'text',
                first: true,
                spans: [text('It plays here as the GIF will: this '), text('font', 'bold'), text(', size, '), text('theme', 'code'), text(' and direction.')],
            },
        ],
        [blank, { kind: 'text', first: true, spans: [text('שלום! Right-to-left lines follow the Direction option.')] }],
        [
            blank,
            { kind: 'tool', first: true, tool: { name: 'Read', state: 'done' }, spans: [text(source)] },
            { kind: 'result', first: true, spans: [text('Ready: press Export GIF')] },
        ],
        [
            blank,
            { kind: 'tool', first: true, tool: { name: 'Update', state: 'done' }, spans: [text('export.config.ts')] },
            { kind: 'result', first: true, spans: [text('Updated export.config.ts with 1 addition and 1 removal')] },
            { kind: 'diff-del', lineNo: 3, spans: [text("theme: 'plain',")] },
            { kind: 'diff-add', lineNo: 3, spans: [text("theme: 'claude',")] },
        ],
    ];
    let budget = rows - box.length;
    const kept = new Set<number>();
    groups.forEach((g, i) => {
        if (rowsOf(g) <= budget) {
            budget -= rowsOf(g);
            kept.add(i);
        }
    });
    // Shown in reading order: the prompt, the tool calls, then the answer lines.
    const order = [0, 3, 4, 1, 2];
    const committed: Line[] = [...box, ...order.filter((i) => kept.has(i)).flatMap((i) => groups[i]!)];
    return {
        committed,
        committedCount: committed.length,
        transient: [],
        status: { kind: 'done', verb: 'Baked', seconds: 3 },
        input: 'drop a file here, or click',
        cursor: true,
        blinkOn: true,
        tokens: 24360,
        key: 'preview',
    };
};

export const ExportPreview = ({ options, source, onFile }: { options: PreviewOptions; source: string; onFile: (file: File) => void }) => {
    const canvas = useRef<HTMLCanvasElement>(null);
    const input = useRef<HTMLInputElement>(null);
    const [size, setSize] = useState<{ w: number; h: number }>();
    useEffect(() => {
        let stale = false;
        (async () => {
            const fonts = await fontsFor(options.font);
            const layout = createLayout({
                cellWidth: cellWidthOf(fonts.fonts.regular, options.fontSize),
                fontSize: options.fontSize,
                cols: options.cols,
                rows: options.rows,
                chrome: options.chrome,
                title: options.title,
                dir: options.dir,
            });
            const frame = demoFrame(options.cols, options.rows, source);
            let rgba: Uint8ClampedArray;
            if (options.renderer === 'canvas') {
                const family = await familyFor(options.font, fonts);
                const make = (w: number, h: number) => Object.assign(document.createElement('canvas'), { width: w, height: h }) as unknown as CanvasLike;
                rgba = createCanvasRenderer(layout, { theme: THEMES[options.theme], createCanvas: make, family }).draw(frameOps(frame, layout));
            } else {
                const r = createAtlasRenderer(layout, { theme: THEMES[options.theme], fonts: fonts.fonts, fallbacks: fonts.fallbacks });
                const idx = r.draw(frameOps(frame, layout));
                rgba = new Uint8ClampedArray(idx.length * 4);
                for (let i = 0; i < idx.length; i += 1) {
                    const c = r.palette.colors[idx[i]!]!;
                    rgba[i * 4] = c[0];
                    rgba[i * 4 + 1] = c[1];
                    rgba[i * 4 + 2] = c[2];
                    rgba[i * 4 + 3] = 255;
                }
            }
            if (stale || !canvas.current) return;
            canvas.current.width = layout.width;
            canvas.current.height = layout.height;
            canvas.current.getContext('2d')!.putImageData(new ImageData(rgba as Uint8ClampedArray<ArrayBuffer>, layout.width, layout.height), 0, 0);
            setSize({ w: layout.width, h: layout.height });
        })();
        return () => {
            stale = true;
        };
    }, [options.renderer, options.dir, options.theme, options.font, options.fontSize, options.cols, options.rows, options.chrome, options.title, source]);

    const open = () => input.current?.click();
    const onKey = (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            open();
        }
    };
    return (
        <div className="export-preview-wrap">
            <div
                className="export-preview"
                role="button"
                tabIndex={0}
                aria-label="Drop a session log here, or press to choose one"
                onClick={open}
                onKeyDown={onKey}
            >
                <canvas ref={canvas} aria-hidden />
                {size && (
                    <span className="export-preview-size">
                        {size.w}×{size.h} px, shown at its real size
                    </span>
                )}
                <input
                    ref={input}
                    type="file"
                    accept=".jsonl,application/x-ndjson"
                    hidden
                    onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) onFile(file);
                        e.target.value = '';
                    }}
                />
            </div>
        </div>
    );
};
