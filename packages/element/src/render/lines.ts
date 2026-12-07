import { formatDuration, formatTokens, lineText, markLine, type Frame, type Line, type MarkedSpan, type MarkRange } from '@conversationjs/core';
import { cx, h, type Child } from './dom';

/*
  One transcript line, the status line and the screen-reader list, as DOM: the same elements, classes and attributes
  as the React Terminal's LineView, StatusLine and ReadableTranscript (packages/react/src/Terminal.tsx), so one
  stylesheet serves both. A parity test holds them together.
*/

const spans = (doc: Document, list: readonly MarkedSpan[]): Child[] =>
    list.map((span) => {
        const text = span.style ? h(doc, 'span', { class: `cvj-s-${span.style}` }, span.text) : span.text;
        return span.mark ? h(doc, 'mark', { class: cx('cvj-mark', span.mark === 'current' && 'cvj-mark-current') }, text) : text;
    });

const GUTTER: Partial<Record<Line['kind'], string>> = { prompt: '❯', text: '●', thinking: '∴', error: '●' };

/** What a click on a line does: expand its block, collapse it, or nothing. */
export type LineToggle = 'expand' | 'collapse' | undefined;

const parts = (
    doc: Document,
    line: Line,
    blinkOn: boolean,
    marks: readonly MarkRange[] | undefined,
): { className: string; content: Child[]; state?: string } => {
    const kind = line.kind;
    const marked = markLine(line, marks);
    if (kind === 'blank') return { className: 'cvj-line cvj-blank', content: [] };
    if (kind === 'tool' && line.tool) {
        const { state, name } = line.tool;
        return {
            className: cx('cvj-line', 'cvj-tool', `cvj-tool-${state}`),
            state,
            content: [
                h(doc, 'span', { class: 'cvj-gutter cvj-bullet', style: state === 'running' && !blinkOn ? 'visibility: hidden;' : undefined }, '●'),
                h(
                    doc,
                    'span',
                    null,
                    h(doc, 'span', { class: 'cvj-tool-name' }, marked.name ? spans(doc, marked.name) : name),
                    marked.spans.length > 0 && ['(', spans(doc, marked.spans), ')'],
                ),
            ],
        };
    }
    if (kind === 'result') {
        return {
            className: cx('cvj-line', 'cvj-result', line.error && 'cvj-result-error'),
            content: [h(doc, 'span', { class: 'cvj-gutter' }, line.first ? '⎿' : ''), h(doc, 'span', null, spans(doc, marked.spans))],
        };
    }
    if (kind === 'diff-add' || kind === 'diff-del' || kind === 'diff-ctx') {
        return {
            className: cx('cvj-line', 'cvj-diff', `cvj-${kind}`),
            content: [
                h(doc, 'span', { class: 'cvj-lineno' }, line.lineNo === undefined ? '' : String(line.lineNo)),
                h(doc, 'span', { class: 'cvj-sign' }, kind === 'diff-add' ? '+' : kind === 'diff-del' ? '-' : ' '),
                h(doc, 'span', null, spans(doc, marked.spans)),
            ],
        };
    }
    if (kind === 'more' || kind === 'notice') return { className: cx('cvj-line', `cvj-${kind}`), content: spans(doc, marked.spans) };
    return {
        className: cx('cvj-line', `cvj-${kind}`, line.first && 'cvj-first'),
        content: [h(doc, 'span', { class: 'cvj-gutter' }, line.first ? (GUTTER[kind] ?? '') : ''), h(doc, 'span', null, spans(doc, marked.spans))],
    };
};

/** One transcript line; a `toggle` line expands or collapses its block on a click. `marks`: its search matches. */
export const lineElement = (
    doc: Document,
    line: Line,
    blinkOn: boolean,
    toggle: LineToggle,
    dir: 'auto' | undefined,
    marks?: readonly MarkRange[],
): HTMLElement => {
    const { className, content, state } = parts(doc, line, blinkOn, marks);
    return h(
        doc,
        'div',
        {
            class: cx(className, toggle && 'cvj-toggle', toggle === 'collapse' && 'cvj-expanded'),
            dir,
            'data-state': state,
            'data-block': toggle ? line.block : undefined,
            title: toggle === 'expand' ? 'Show all (ctrl+o: all)' : toggle === 'collapse' ? 'Show less' : undefined,
        },
        content,
    );
};

/** The pinned status line: spinner and verb while working, the time taken when done, blank before. */
export const statusElement = (doc: Document, frame: Frame): HTMLElement => {
    const { status } = frame;
    if (status.kind === 'idle') return h(doc, 'div', { class: 'cvj-status' });
    if (status.kind === 'done') {
        return h(doc, 'div', { class: 'cvj-status cvj-status-done', 'data-testid': 'cvj-status' }, `✻ ${status.verb} for ${formatDuration(status.seconds)}`);
    }
    const details = [formatDuration(status.seconds), status.tokens > 0 ? `↓ ${formatTokens(status.tokens)} tokens` : '', 'esc to interrupt']
        .filter(Boolean)
        .join(' · ');
    return h(
        doc,
        'div',
        { class: 'cvj-status cvj-status-working', 'data-testid': 'cvj-status' },
        h(doc, 'span', { class: 'cvj-glyph' }, status.glyph),
        h(doc, 'span', { class: 'cvj-verb' }, `${status.verb}…`),
        ' ',
        h(doc, 'span', { class: 'cvj-dim' }, `(${details})`),
    );
};

/** The settled transcript as text, one item per line, for screen readers. */
export const readableItems = (lines: readonly Line[], count: number): string[] => {
    const items: string[] = [];
    for (const line of lines.slice(0, count)) {
        if (line.kind === 'blank') continue;
        const text = lineText(line);
        if (line.kind === 'tool' && line.tool) items.push(text ? `${line.tool.name}(${text})` : line.tool.name);
        else if (line.kind === 'diff-add') items.push(`+ ${text}`);
        else if (line.kind === 'diff-del') items.push(`- ${text}`);
        else if (line.kind === 'prompt' && line.first) items.push(`You: ${text}`);
        else items.push(text);
    }
    return items;
};
