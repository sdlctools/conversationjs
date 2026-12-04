import type { Line, LineKind, Span } from './types';

/*
  Text helpers: the light Markdown a terminal shows (bold, code, italic,
  headings, fenced code), revealing lines a character at a time, and the
  formats Claude Code uses for durations, sizes and token counts.
*/

const INLINE_RE = /(\*\*[^*\n]+\*\*|__[^_\n]+__|`[^`\n]+`|\[[^\]\n]+\]\([^)\s]+\)|(?<![\w*])\*[^*\s][^*\n]*?\*(?![\w*])|(?<![\w_])_[^_\s][^_\n]*?_(?![\w_]))/;

/** One line of Markdown's inline syntax as styled spans. */
export const inlineSpans = (text: string): Span[] => {
    const spans: Span[] = [];
    let rest = text;
    while (rest) {
        const match = INLINE_RE.exec(rest);
        if (!match) {
            spans.push({ text: rest });
            break;
        }
        if (match.index > 0) spans.push({ text: rest.slice(0, match.index) });
        const token = match[0];
        if (token.startsWith('**') || token.startsWith('__')) spans.push({ text: token.slice(2, -2), style: 'bold' });
        else if (token.startsWith('`')) spans.push({ text: token.slice(1, -1), style: 'code' });
        else if (token.startsWith('[')) spans.push({ text: token.slice(1, token.indexOf(']')), style: 'link' });
        else spans.push({ text: token.slice(1, -1), style: 'italic' });
        rest = rest.slice(match.index + token.length);
    }
    return spans;
};

/** A block of Markdown as terminal lines of `kind`; the first carries the gutter. */
export const markdownLines = (markdown: string, kind: LineKind = 'text'): Line[] => {
    const lines: Line[] = [];
    let fenced = false;
    for (const raw of markdown.replace(/\r\n/g, '\n').split('\n')) {
        if (/^\s*```/.test(raw)) {
            fenced = !fenced;
            continue;
        }
        let spans: Span[];
        if (fenced) spans = [{ text: raw, style: 'code' }];
        else {
            const heading = /^#{1,6}\s+(.*)$/.exec(raw);
            if (heading) spans = [{ text: heading[1] ?? '', style: 'bold' }];
            else spans = inlineSpans(raw.replace(/^(\s*)[*+] /, '$1- '));
        }
        if (kind === 'thinking') spans = spans.map((span) => ({ ...span, style: span.style === 'bold' ? 'bold' : 'italic' }));
        lines.push({ kind, spans, first: lines.length === 0 });
    }
    // Drop trailing empty lines; collapse runs of empty lines into one.
    while (lines.length > 1 && lineText(lines.at(-1)!) === '') lines.pop();
    return lines.filter((line, index) => !(index > 0 && lineText(line) === '' && lineText(lines[index - 1]!) === ''));
};

export const plainLines = (text: string, kind: LineKind, style?: Span['style']): Line[] =>
    text.split('\n').map((line, index) => ({ kind, spans: [style ? { text: line, style } : { text: line }], first: index === 0 }));

export const lineText = (line: Line): string => line.spans.map((span) => span.text).join('');

/** How many characters `revealLines` counts in these lines (a line break counts as one). */
export const charCount = (lines: readonly Line[]): number =>
    lines.reduce((sum, line, index) => sum + line.spans.reduce((s, span) => s + span.text.length, 0) + (index > 0 ? 1 : 0), 0);

/** The first `count` characters of these lines, as lines — text streaming in. */
export const revealLines = (lines: readonly Line[], count: number): Line[] => {
    const out: Line[] = [];
    let left = count;
    for (const [index, line] of lines.entries()) {
        if (index > 0) {
            if (left <= 0) break;
            left -= 1;
        }
        const spans: Span[] = [];
        for (const span of line.spans) {
            if (left <= 0) break;
            if (span.text.length <= left) {
                spans.push(span);
                left -= span.text.length;
            } else {
                spans.push({ ...span, text: span.text.slice(0, left) });
                left = 0;
            }
        }
        out.push({ ...line, spans });
        if (left <= 0) break;
    }
    return out;
};

/** Shorten to `max` characters with an ellipsis. */
export const truncate = (text: string, max: number): string => (text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text);

/** The first line, shortened. */
export const oneLine = (text: string, max: number): string => {
    const lines = text.trim().split('\n');
    const first = lines[0] ?? '';
    return truncate(lines.length > 1 ? `${first} …` : first, max);
};

/** "54s", "1m 54s", "2h 3m". */
export const formatDuration = (seconds: number): string => {
    const s = Math.max(0, Math.floor(seconds));
    if (s < 60) return `${s}s`;
    if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
    return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
};

/** A playback position as a clock: "0:28", "12:05", "1:02:03". */
export const formatClock = (ms: number): string => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const mm = Math.floor((s % 3600) / 60);
    const ss = String(s % 60).padStart(2, '0');
    return s < 3600 ? `${mm}:${ss}` : `${Math.floor(s / 3600)}:${String(mm).padStart(2, '0')}:${ss}`;
};

/** "950", "1.2k", "34k", "1.2M", "15M". */
export const formatTokens = (tokens: number): string => {
    if (tokens < 1000) return String(tokens);
    if (tokens < 10_000) return `${(tokens / 1000).toFixed(1)}k`;
    if (tokens < 999_500) return `${Math.round(tokens / 1000)}k`;
    if (tokens < 9_950_000) return `${(tokens / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
    return `${Math.round(tokens / 1e6)}M`;
};

/** "485.2KB". */
export const formatBytes = (bytes: number): string => {
    if (bytes < 1024) return `${bytes}B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)}MB`;
};

/** A path as Claude Code shows it: relative to the session's working directory when inside it. */
export const relativePath = (path: string, cwd: string | undefined): string => {
    // Absolute, or from a home folder shown as ~ (a log redacted with --home).
    if (!cwd || !/^[/~]/.test(path)) return path;
    const base = cwd.endsWith('/') ? cwd : `${cwd}/`;
    return path.startsWith(base) ? path.slice(base.length) : path;
};

/** A small, stable hash — to pick a spinner verb per turn that is the same on every replay. */
export const hashString = (text: string): number => {
    let hash = 2166136261;
    for (let index = 0; index < text.length; index += 1) {
        hash ^= text.charCodeAt(index);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0;
};
