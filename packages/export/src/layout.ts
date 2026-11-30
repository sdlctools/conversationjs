import type { Frame, Line, Span, ThemeColors } from '@conversationjs/core';
import { clusterWidth, graphemes, ZWJ, ZWNJ } from './text/clusters';
import { mirror, resolveLevels, reorder, type Direction } from './text/bidi';
import { joinArabicCells, mergeArabicWords, type Cluster } from './text/arabic';

/*
  The shared layout: a player Frame → drawing operations on a grid of whole-pixel cells, the same for every renderer
  (atlas, canvas) and every platform. What the DOM Terminal draws with CSS, this draws with numbers: the transcript
  bottom-aligned, Claude Code's gutters and bands, the status line, the token counter, the prompt box.

  Text is split into grapheme clusters, each 0–2 cells wide; the bidirectional algorithm runs on each logical line
  with the base direction from `dir` (design decision 9); Arabic words are merged for a shaper (docs/guides/arabic.md);
  lines wrap at spaces, and each wrapped row is put in display order. A right-to-left line is mirrored: it starts at
  the right edge, and its gutter and indent are on the right.
*/

export type ColorKey = keyof ThemeColors;

export interface LayoutOptions {
    /** The width of a cell, px: the font's advance rounded up (`cellWidthOf`). */
    cellWidth: number;
    /** Columns of text (default 100). */
    cols?: number;
    /** Rows of transcript (default 22). */
    rows?: number;
    /** px (default 14). */
    fontSize?: number;
    /** A row's height in ems (default 1.55, as the Terminal). */
    lineHeight?: number;
    /** Draw the window's title bar (default true). */
    chrome?: boolean;
    /** The window's title (default "claude"). */
    title?: string;
    /** 'ltr' (default), 'rtl' (the whole terminal mirrored), 'auto' (line by line). */
    dir?: Direction;
    /** Arabic: 'words' (shaped as wholes, the default), 'cells' (joined forms per cell), 'none'. */
    arabic?: 'words' | 'cells' | 'none';
}

export interface Layout extends Required<LayoutOptions> {
    rowHeight: number;
    padX: number;
    titleHeight: number;
    /** Where the transcript starts, px from the top. */
    top: number;
    /** The image, px. */
    width: number;
    height: number;
    /** The baseline within a row, px from the row's top. */
    baseline: number;
    /** The prompt box's border. */
    box: { x: number; y: number; w: number; h: number; r: number };
    /** The title bar's three dots. */
    dots: { cx: number; cy: number; r: number }[];
}

export const createLayout = (o: LayoutOptions): Layout => {
    const cols = o.cols ?? 100;
    const rows = o.rows ?? 22;
    const fontSize = o.fontSize ?? 14;
    const lineHeight = o.lineHeight ?? 1.55;
    const chrome = o.chrome ?? true;
    const rowHeight = Math.round(fontSize * lineHeight);
    const padX = 14;
    const titleHeight = chrome ? 34 : 0;
    const top = titleHeight + 8;
    const width = padX * 2 + cols * o.cellWidth;
    const height = top + (rows + 3) * rowHeight + 16;
    return {
        cellWidth: o.cellWidth,
        cols,
        rows,
        fontSize,
        lineHeight,
        chrome,
        title: o.title ?? 'claude',
        dir: o.dir ?? 'ltr',
        arabic: o.arabic ?? 'words',
        rowHeight,
        padX,
        titleHeight,
        top,
        width,
        height,
        baseline: Math.round(rowHeight / 2 + fontSize * 0.35),
        box: { x: padX - 6, y: top + (rows + 2) * rowHeight, w: width - 2 * (padX - 6), h: rowHeight + 5, r: 6 },
        dots: [0, 1, 2].map((i) => ({ cx: 17 + i * 16, cy: titleHeight / 2, r: 5 })),
    };
};

/** What a renderer draws, in order. Glyph `x`, `y` are the top left of the cluster's first cell. */
export type DrawOp =
    | { t: 'rect'; x: number; y: number; w: number; h: number; color: ColorKey }
    | {
          t: 'glyph';
          x: number;
          y: number;
          g: string;
          w: number;
          color: ColorKey;
          bg: ColorKey;
          bold?: boolean;
          italic?: boolean;
          underline?: boolean;
          word?: boolean;
      }
    | { t: 'chrome'; title: string };

interface Style {
    color: ColorKey;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
}
interface Cell extends Cluster, Style {}
/** A row of cells in display order, placed from `col` cells after the row's start edge (right edge when `rtl`). */
interface Run {
    col: number;
    cells: Cell[];
}
interface Row {
    bg?: ColorKey;
    rtl: boolean;
    runs: Run[];
}

const styleOf = (s: Span, base: ColorKey): Style => ({
    color: s.style === 'code' ? 'code' : s.style === 'dim' ? 'dim' : base,
    ...(s.style === 'bold' ? { bold: true } : {}),
    ...(s.style === 'italic' ? { italic: true } : {}),
    ...(s.style === 'link' ? { underline: true } : {}),
});

/** One logical line of styled characters → cells (clusters with widths and bidi levels), Arabic merged. */
const cellsOf = (chars: readonly { ch: string; st: Style }[], base: 'ltr' | 'rtl' | 'auto', L: Layout): { cells: Cell[]; rtl: boolean } => {
    const text = chars.map((c) => c.ch).join('');
    const { levels, rtl } = resolveLevels(text, base);
    const styleAt: Style[] = [];
    for (const c of chars) for (let k = 0; k < c.ch.length; k += 1) styleAt.push(c.st);
    const keepJoiners = L.arabic !== 'none';
    let cells: Cell[] = [];
    for (const { segment, index } of graphemes(text)) {
        const w = clusterWidth(segment);
        if (w === 0 && !(keepJoiners && (segment === ZWNJ || segment === ZWJ))) continue;
        cells.push({ g: segment, w, level: levels ? levels[index]! : 0, ...styleAt[index]! });
    }
    if (L.arabic === 'words') cells = mergeArabicWords(cells);
    else if (L.arabic === 'cells') cells = joinArabicCells(cells);
    return { cells: keepJoiners ? cells.filter((c) => c.w > 0) : cells, rtl };
};

/** Wrap cells (logical order) into rows of at most `width` cells, at spaces when it can. */
const wrap = (cells: Cell[], width: number): Cell[][] => {
    const out: Cell[][] = [];
    let start = 0;
    while (start < cells.length) {
        let used = 0;
        let end = start;
        while (end < cells.length && used + cells[end]!.w <= width) used += cells[end++]!.w;
        if (end === cells.length) {
            out.push(cells.slice(start));
            break;
        }
        let brk = -1;
        for (let i = end; i > start; i -= 1) {
            if (cells[i]!.g === ' ') {
                brk = i;
                break;
            }
        }
        if (brk > start) {
            out.push(cells.slice(start, brk));
            start = brk + 1;
        } else {
            const take = Math.max(end, start + 1);
            out.push(cells.slice(start, take));
            start = take;
        }
    }
    return out.length ? out : [[]];
};

const plain = (text: string, color: ColorKey): Cell[] =>
    graphemes(text).flatMap(({ segment }) => (clusterWidth(segment) ? [{ g: segment, w: clusterWidth(segment), level: 0, color }] : []));

const GUTTER: Partial<Record<Line['kind'], string>> = { prompt: '❯', text: '●', thinking: '∴', error: '●' };

/** The text and its direction base for a line, under the layout's `dir`. */
const baseFor = (L: Layout): 'ltr' | 'rtl' | 'auto' => L.dir;

const lineRows = (line: Line, L: Layout, blinkOn: boolean): Row[] => {
    let indent = 2;
    let gutter: Run[] = [];
    let base: ColorKey = 'fg';
    let bg: ColorKey | undefined;
    let spans: readonly Span[] = line.spans;
    switch (line.kind) {
        case 'blank':
            return [{ rtl: false, runs: [] }];
        case 'tool': {
            const state = line.tool!.state;
            const bullet: ColorKey | null = state === 'running' ? (blinkOn ? 'dim' : null) : state === 'done' ? 'success' : 'error';
            gutter = bullet ? [{ col: 0, cells: plain('●', bullet) }] : [];
            spans = [{ text: line.tool!.name, style: 'bold' }, ...(line.spans.length ? [{ text: '(' }, ...line.spans, { text: ')' }] : [])];
            break;
        }
        case 'result':
            indent = 7;
            base = line.error ? 'error' : 'dim';
            if (line.first) gutter = [{ col: 2, cells: plain('⎿', base) }];
            break;
        case 'diff-add':
        case 'diff-del':
        case 'diff-ctx': {
            indent = 12;
            bg = line.kind === 'diff-add' ? 'addBg' : line.kind === 'diff-del' ? 'delBg' : undefined;
            if (line.kind === 'diff-ctx') base = 'dim';
            const sign = line.kind === 'diff-add' ? '+' : line.kind === 'diff-del' ? '-' : ' ';
            gutter = [
                // The line number is one run (it reads the same in a mirrored line) ending next to the sign, as the
                // DOM aligns it to its column's end in either direction.
                { col: 9 - String(line.lineNo ?? '').length, cells: plain(String(line.lineNo ?? ''), 'dim') },
                { col: 10, cells: plain(sign, line.kind === 'diff-add' ? 'success' : line.kind === 'diff-del' ? 'error' : 'dim') },
            ];
            break;
        }
        case 'more':
            indent = 7;
            base = 'dim';
            break;
        case 'notice':
            indent = 0;
            base = 'dim';
            break;
        case 'thinking':
            base = 'dim';
            break;
        case 'error':
            base = 'error';
            break;
        case 'prompt':
            bg = 'promptBg';
            break;
    }
    const mark = GUTTER[line.kind];
    if (line.first && mark) gutter = [{ col: 0, cells: plain(mark, line.kind === 'prompt' ? 'dim' : base) }];

    // Logical lines (a span can hold newlines); tabs as four spaces.
    const logical: { ch: string; st: Style }[][] = [[]];
    for (const s of spans) {
        const st = styleOf(s, base);
        for (const ch of s.text.replace(/\t/g, '    ')) {
            if (ch === '\n') logical.push([]);
            else logical.at(-1)!.push({ ch, st });
        }
    }
    // The line's direction: under 'auto', the whole line's first strong character decides (as dir="auto" on an
    // element); every logical line and wrapped row keeps it.
    let dirBase = baseFor(L);
    if (dirBase === 'auto') dirBase = resolveLevels(logical.map((l) => l.map((c) => c.ch).join('')).join('\n'), 'auto').rtl ? 'rtl' : 'ltr';
    const rows: Row[] = [];
    const width = Math.max(1, L.cols - indent);
    for (const chars of logical) {
        const { cells, rtl } = cellsOf(chars, dirBase, L);
        for (const piece of wrap(cells, width))
            rows.push({ ...(bg ? { bg } : {}), rtl: rtl || dirBase === 'rtl', runs: [{ col: indent, cells: reorder(piece) }] });
    }
    // A right-to-left line's gutter marks are drawn mirrored, as the browser draws them (`❯` → `❮`).
    rows[0]!.runs.unshift(...(rows[0]!.rtl ? gutter.map((r) => ({ ...r, cells: r.cells.map((c) => ({ ...c, g: mirror(c.g) })) })) : gutter));
    return rows;
};

const caches = new WeakMap<Layout, WeakMap<Line, Row[]>>();
const rowsOf = (line: Line, L: Layout, blinkOn: boolean): Row[] => {
    if (line.tool?.state === 'running') return lineRows(line, L, blinkOn);
    let cache = caches.get(L);
    if (!cache) caches.set(L, (cache = new WeakMap()));
    let rows = cache.get(line);
    if (!rows) cache.set(line, (rows = lineRows(line, L, true)));
    return rows;
};

export const formatDuration = (s: number): string => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`);

const runWidth = (cells: readonly Cell[]) => cells.reduce((n, c) => n + c.w, 0);

/** A frame → the operations that draw it. */
export const frameOps = (frame: Frame, L: Layout): DrawOp[] => {
    const ops: DrawOp[] = [
        { t: 'rect', x: 0, y: 0, w: L.width, h: L.height, color: 'bg' },
        { t: 'chrome', title: L.title },
    ];
    const place = (y: number, run: Run, rtl: boolean, bg: ColorKey) => {
        const w = runWidth(run.cells);
        // From the row's start edge; a right-to-left row starts at the right.
        let col = rtl ? L.cols - run.col - w : run.col;
        for (const c of run.cells) {
            if (c.g !== ' ')
                ops.push({
                    t: 'glyph',
                    x: L.padX + Math.round(col * L.cellWidth),
                    y,
                    g: c.g,
                    w: c.w,
                    color: c.color,
                    bg,
                    ...(c.bold ? { bold: true } : {}),
                    ...(c.italic ? { italic: true } : {}),
                    ...(c.underline ? { underline: true } : {}),
                    ...(c.word ? { word: true } : {}),
                });
            col += c.w;
        }
    };

    const lines: Line[] = [];
    for (let i = frame.committedCount - 1, budget = L.rows; i >= 0 && budget > 0; i -= 1, budget -= 1) lines.unshift(frame.committed[i]!);
    lines.push(...frame.transient);
    let rows: Row[] = [];
    for (const line of lines) rows.push(...rowsOf(line, L, line.tool?.state === 'running' ? frame.blinkOn : true));
    rows = rows.slice(-L.rows);
    const first = L.rows - rows.length;
    rows.forEach((row, i) => {
        const y = L.top + (first + i) * L.rowHeight;
        if (row.bg) ops.push({ t: 'rect', x: 0, y, w: L.width, h: L.rowHeight, color: row.bg });
        for (const run of row.runs) place(y, run, row.rtl, row.bg ?? 'bg');
    });

    // The window's own rows: under 'rtl' mirrored with everything else; under 'auto' they stay left to right, but
    // the prompt box follows its input.
    const windowRtl = L.dir === 'rtl';
    const statusY = L.top + L.rows * L.rowHeight;
    const st = frame.status;
    const status: Cell[] = [];
    if (st.kind === 'done') status.push(...plain(`✻ ${st.verb} for ${formatDuration(st.seconds)}`, 'dim'));
    else if (st.kind === 'working') {
        const details = [formatDuration(st.seconds), st.tokens > 0 ? `↓ ${st.tokens} tokens` : '', 'esc to interrupt'].filter(Boolean).join(' · ');
        status.push(...plain(st.glyph, 'accent'), ...plain(' ', 'accent'));
        status.push(...plain(`${st.verb}…`, 'accent'), ...plain(' ', 'dim'), ...plain(`(${details})`, 'dim'));
    }
    // The window's text runs through bidi too: under 'rtl', "29172 tokens" reads "tokens 29172", as in the browser.
    const windowRun = (cells: Cell[]): Cell[] => {
        const { levels } = resolveLevels(cells.map((c) => c.g).join(''), windowRtl ? 'rtl' : 'ltr');
        let k = 0;
        return reorder(
            cells.map((c) => {
                const level = levels ? levels[k]! : 0;
                k += c.g.length;
                return { ...c, level };
            }),
        );
    };
    if (status.length) place(statusY, { col: 0, cells: windowRun(status) }, windowRtl, 'bg');
    if (frame.tokens !== undefined) {
        const cells = windowRun(plain(`${frame.tokens} tokens`, 'dim'));
        place(statusY + L.rowHeight, { col: L.cols - runWidth(cells), cells }, windowRtl, 'bg');
    }

    // The prompt box: the input's last line (a multi-line prompt keeps its newlines), laid out like the transcript;
    // the end of what is typed stays visible, and the cursor follows it.
    const lastLine = frame.input.split('\n').at(-1) ?? '';
    const inputBase = L.dir === 'auto' ? 'auto' : L.dir;
    const { cells: all, rtl: inputRtl } = cellsOf(
        [...lastLine].map((ch) => ({ ch, st: { color: 'fg' as ColorKey } })),
        inputBase,
        L,
    );
    let used = 0;
    let from = all.length;
    while (from > 0 && used + all[from - 1]!.w <= L.cols - 4) used += all[--from]!.w;
    const visible = all.slice(from);
    const boxRtl = L.dir === 'rtl' || (L.dir === 'auto' && inputRtl);
    const boxY = L.box.y + 2;
    place(boxY, { col: 0.25, cells: plain(boxRtl ? mirror('❯') : '❯', 'dim') }, boxRtl, 'bg');
    place(boxY, { col: 2.25, cells: reorder(visible) }, boxRtl, 'bg');
    if (frame.cursor) place(boxY, { col: 2.25 + runWidth(visible), cells: plain('▌', 'dim') }, boxRtl, 'bg');
    return ops;
};
