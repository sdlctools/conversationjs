import { memo, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type ReactNode } from 'react';
import { formatDuration, formatTokens, lineText, markKey, markLine, type Frame, type Line, type MarkedSpan, type MarkRange } from '@conversationjs/core';
import { useFollowOutput } from './useFollowOutput';
import { TERMINAL_DEFAULTS } from './defaults';
import type { TerminalSearch } from './useTranscriptSearch';

/*
  A frame drawn as Claude Code's terminal: the transcript, then, pinned
  below it, the status line, a gap and the prompt box, so the prompt never
  moves.

  The transcript scrolls like a terminal's: untouched, it follows new
  output; scrolled up, it stays where the reader put it while output keeps
  arriving; back at the bottom, it follows again (`useFollowOutput`). With
  `scrollback={false}` it is a fixed window instead — bottom-aligned, older
  lines leaving at the top — for a page where it is only a picture.

  Purely presentational: give it a `frame` (from `useTranscriptPlayer`, or
  from `frameAt` for a still). Styling is in `styles.css`, themed with
  `--cvj-*` custom properties.

  The moving text is hidden from screen readers, which get the settled
  transcript as a list instead.
*/

export interface TerminalProps {
    frame: Frame;
    /** The window's title, e.g. "~/app — claude". */
    title?: ReactNode;
    /** Rows of transcript shown (default 18). */
    rows?: number;
    /**
     * Let the reader scroll back through the transcript, as in a terminal: it
     * follows new output while scrolled to the bottom and stays put while
     * scrolled up (default true). `false`: a fixed window showing the last rows.
     */
    scrollback?: boolean;
    /** At most this many lines are kept in the DOM with `scrollback` (default 3000). */
    maxScrollback?: number;
    theme?: 'dark' | 'light';
    /** Buttons for the title bar. */
    actions?: ReactNode;
    /** A bar drawn under the title bar (the player's controls). */
    toolbar?: ReactNode;
    /** Search matches to highlight, and one to bring into view (`useTranscriptSearch`'s `terminal`). */
    search?: TerminalSearch;
    /** Keys pressed anywhere inside the terminal (the player's Ctrl+F). */
    onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void;
    /** Draw the window's title bar (default true). */
    chrome?: boolean;
    /** The accessible name of the terminal (default "Claude Code session"). */
    label?: string;
    /** Give screen readers the settled transcript as a list (default true). */
    transcriptForScreenReaders?: boolean;
    /** Show the conversation's token count at the bottom right, as Claude Code does (default true). */
    showTokens?: boolean;
    /**
     * Tool calls are shown short; a click on one (its header, or its "… +N
     * lines") shows its full command and output, and Ctrl+O in the focused
     * terminal toggles all (default true).
     */
    expandable?: boolean;
    /**
     * The terminal's direction (default 'ltr'). 'rtl' makes the whole terminal right to left, as an RTL page: lines
     * start at the right, gutters on the right, the token counter on the left. 'auto' decides line by line from each
     * line's first strong character (Arabic or Hebrew lines at the right, English at the left); the window itself
     * stays left to right. The GIF export takes the same option, so its frames match.
     */
    dir?: 'ltr' | 'rtl' | 'auto';
    className?: string;
    style?: CSSProperties;
}

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

const SpanView = ({ span }: { span: MarkedSpan }) => {
    const text = span.style ? <span className={`cvj-s-${span.style}`}>{span.text}</span> : <>{span.text}</>;
    return span.mark ? <mark className={cx('cvj-mark', span.mark === 'current' && 'cvj-mark-current')}>{text}</mark> : text;
};

const Spans = ({ spans }: { spans: readonly MarkedSpan[] }) => (
    <>
        {spans.map((span, index) => (
            <SpanView key={index} span={span} />
        ))}
    </>
);

const GUTTER: Partial<Record<Line['kind'], string>> = { prompt: '❯', text: '●', thinking: '∴', error: '●' };

/** What a click on a line does: expand its block, collapse it, or nothing. */
export type LineToggle = 'expand' | 'collapse' | undefined;

const lineParts = (line: Line, blinkOn: boolean, marks: readonly MarkRange[] | undefined): { className: string; content: ReactNode; state?: string } => {
    const kind = line.kind;
    const marked = markLine(line, marks);
    const spans = marked.spans;
    if (kind === 'blank') return { className: 'cvj-line cvj-blank', content: null };
    if (kind === 'tool' && line.tool) {
        const { state, name } = line.tool;
        return {
            className: cx('cvj-line', 'cvj-tool', `cvj-tool-${state}`),
            state,
            content: (
                <>
                    <span className="cvj-gutter cvj-bullet" style={state === 'running' && !blinkOn ? { visibility: 'hidden' } : undefined}>
                        ●
                    </span>
                    <span>
                        <span className="cvj-tool-name">{marked.name ? <Spans spans={marked.name} /> : name}</span>
                        {spans.length > 0 && (
                            <>
                                (<Spans spans={spans} />)
                            </>
                        )}
                    </span>
                </>
            ),
        };
    }
    if (kind === 'result') {
        return {
            className: cx('cvj-line', 'cvj-result', line.error && 'cvj-result-error'),
            content: (
                <>
                    <span className="cvj-gutter">{line.first ? '⎿' : ''}</span>
                    <span>
                        <Spans spans={spans} />
                    </span>
                </>
            ),
        };
    }
    if (kind === 'diff-add' || kind === 'diff-del' || kind === 'diff-ctx') {
        return {
            className: cx('cvj-line', 'cvj-diff', `cvj-${kind}`),
            content: (
                <>
                    <span className="cvj-lineno">{line.lineNo ?? ''}</span>
                    <span className="cvj-sign">{kind === 'diff-add' ? '+' : kind === 'diff-del' ? '-' : ' '}</span>
                    <span>
                        <Spans spans={spans} />
                    </span>
                </>
            ),
        };
    }
    if (kind === 'more' || kind === 'notice') return { className: cx('cvj-line', `cvj-${kind}`), content: <Spans spans={spans} /> };
    return {
        className: cx('cvj-line', `cvj-${kind}`, line.first && 'cvj-first'),
        content: (
            <>
                <span className="cvj-gutter">{line.first ? (GUTTER[kind] ?? '') : ''}</span>
                <span>
                    <Spans spans={spans} />
                </span>
            </>
        ),
    };
};

/** One transcript line. Memoised: settled lines never change. A `toggle` line expands or collapses its block on a click. */
export const LineView = memo(function LineView({
    line,
    blinkOn,
    toggle,
    dir,
    marks,
}: {
    line: Line;
    blinkOn: boolean;
    toggle?: LineToggle;
    dir?: 'auto';
    /** Search matches in this line. */
    marks?: readonly MarkRange[];
}) {
    const { className, content, state } = lineParts(line, blinkOn, marks);
    return (
        <div
            className={cx(className, toggle && 'cvj-toggle', toggle === 'collapse' && 'cvj-expanded')}
            dir={dir}
            data-state={state}
            data-block={toggle ? line.block : undefined}
            title={toggle === 'expand' ? 'Show all (ctrl+o: all)' : toggle === 'collapse' ? 'Show less' : undefined}
        >
            {content}
        </div>
    );
});

/** The pinned status line: spinner and verb while working, the time taken when done, blank before. */
export const StatusLine = ({ frame }: { frame: Frame }) => {
    const { status } = frame;
    if (status.kind === 'idle') return <div className="cvj-status" />;
    if (status.kind === 'done') {
        return (
            <div className="cvj-status cvj-status-done" data-testid="cvj-status">
                ✻ {status.verb} for {formatDuration(status.seconds)}
            </div>
        );
    }
    const details = [formatDuration(status.seconds), status.tokens > 0 ? `↓ ${formatTokens(status.tokens)} tokens` : '', 'esc to interrupt']
        .filter(Boolean)
        .join(' · ');
    return (
        <div className="cvj-status cvj-status-working" data-testid="cvj-status">
            <span className="cvj-glyph">{status.glyph}</span>
            <span className="cvj-verb">{status.verb}…</span> <span className="cvj-dim">({details})</span>
        </div>
    );
};

/** The settled transcript as a list, for screen readers. */
const ReadableTranscript = memo(function ReadableTranscript({ lines, count }: { lines: readonly Line[]; count: number }) {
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
    return (
        <ol className="cvj-visually-hidden" lang="en">
            {items.map((item, index) => (
                <li key={index}>{item}</li>
            ))}
        </ol>
    );
});

export const Terminal = ({
    frame,
    title,
    rows = TERMINAL_DEFAULTS.rows,
    scrollback = TERMINAL_DEFAULTS.scrollback,
    maxScrollback = TERMINAL_DEFAULTS.maxScrollback,
    theme = TERMINAL_DEFAULTS.theme,
    actions,
    toolbar,
    search,
    onKeyDown,
    chrome = TERMINAL_DEFAULTS.chrome,
    label = TERMINAL_DEFAULTS.label,
    transcriptForScreenReaders = TERMINAL_DEFAULTS.transcriptForScreenReaders,
    showTokens = TERMINAL_DEFAULTS.showTokens,
    expandable = TERMINAL_DEFAULTS.expandable,
    dir = TERMINAL_DEFAULTS.dir,
    className,
    style,
}: TerminalProps) => {
    const scroller = useRef<HTMLDivElement>(null);
    const committedCount = frame.committedCount;

    // The transcript started over (a restart, a loop, a seek back): a new generation, followed from the bottom.
    const generation = useRef(0);
    const lastCount = useRef(0);
    if (committedCount < lastCount.current) generation.current += 1;
    lastCount.current = committedCount;
    const follow = useFollowOutput(scroller, frame.key, { enabled: scrollback, resetKey: generation.current });

    // Without scrollback only the last `rows` lines can be visible (each is at least a row).
    const keep = scrollback ? maxScrollback : rows;
    const fromCommitted = Math.max(0, committedCount - Math.max(0, keep - frame.transient.length));
    const [expanded, setExpanded] = useState<ReadonlySet<string>>(() => new Set());
    const [expandAll, setExpandAll] = useState(false);
    const shown = (block: string) => expandAll !== expanded.has(block);

    // A search match to bring into view: its block opened (once per reveal), then its line scrolled to (below).
    const reveal = search?.reveal;
    const revealed = useRef(0);
    useEffect(() => {
        if (!reveal || revealed.current === reveal.seq) return;
        if (reveal.sub === undefined || !expandable) return;
        const block = frame.committed[reveal.line]?.block;
        if (block === undefined || expandAll !== expanded.has(block)) return;
        setExpanded((before) => {
            const next = new Set(before);
            if (expandAll) next.delete(block);
            else next.add(block);
            return next;
        });
    }, [reveal, expandable, frame.committed, expandAll, expanded]);
    useLayoutEffect(() => {
        const element = scroller.current;
        if (!reveal || revealed.current === reveal.seq || !element) return;
        const mark = element.querySelector<HTMLElement>('.cvj-mark-current');
        if (!mark) return;
        revealed.current = reveal.seq;
        if (!scrollback) return;
        // Scroll the transcript only (scrollIntoView would move the page too), the match in its middle.
        const box = element.getBoundingClientRect();
        const at = mark.getBoundingClientRect();
        element.scrollTop += at.top - box.top - (element.clientHeight - at.height) / 2;
        follow.leave();
    });

    const visible: { line: Line; key: string; toggle?: LineToggle; marks?: readonly MarkRange[] }[] = [];
    // A block's lines come together: its first line says whether it can grow, the rest follow.
    let block: { id: string; state: LineToggle } | undefined;
    const add = (line: Line, key: string) => {
        if (!expandable || !line.block) {
            block = undefined;
            visible.push({ line, key });
            return;
        }
        if (line.expand) {
            if (shown(line.block)) {
                block = { id: line.block, state: 'collapse' };
                line.expand().forEach((full, index) => visible.push({ line: full, key: `${key}x${index}`, toggle: index === 0 ? 'collapse' : undefined }));
            } else {
                block = { id: line.block, state: 'expand' };
                visible.push({ line, key, toggle: 'expand' });
            }
            return;
        }
        if (block?.id !== line.block) block = { id: line.block, state: undefined };
        if (block.state === 'collapse') return; // its full lines are already drawn
        visible.push({ line, key, toggle: block.state === 'expand' && line.kind === 'more' ? 'expand' : undefined });
    };
    for (let index = fromCommitted; index < committedCount; index += 1) add(frame.committed[index]!, `c${index}`);
    if (search) {
        // The keys of settled lines are `c<index>`, and `c<index>x<n>` for a block's full lines: search's `markKey`.
        for (const item of visible) {
            const key = /^c(\d+)(?:x(\d+))?$/.exec(item.key);
            if (key) item.marks = search.marks(markKey(Number(key[1]), key[2] === undefined ? undefined : Number(key[2])));
        }
    }
    frame.transient.forEach((line, index) => add(line, `t${index}`));

    const toggleBlock = (event: MouseEvent<HTMLElement>) => {
        // A click that ends a text selection is for copying, not for toggling.
        if (window.getSelection()?.toString()) return;
        const block = (event.target as HTMLElement).closest<HTMLElement>('[data-block]')?.dataset.block;
        if (!block) return;
        setExpanded((before) => {
            const next = new Set(before);
            if (next.has(block)) next.delete(block);
            else next.add(block);
            return next;
        });
    };

    return (
        <figure
            className={cx('cvj-terminal', `cvj-theme-${theme}`, className)}
            style={{ ...style, ['--cvj-rows' as string]: rows }}
            aria-label={label}
            data-cvj-status={frame.status.kind}
            onKeyDown={onKeyDown}
        >
            {chrome && (
                <div className="cvj-titlebar">
                    <span className="cvj-dots" aria-hidden>
                        <i />
                        <i />
                        <i />
                    </span>
                    <span className="cvj-title" dir="ltr">
                        {title}
                    </span>
                    <span className="cvj-actions">{actions}</span>
                </div>
            )}
            {toolbar}
            <div className="cvj-screen" dir={dir === 'rtl' ? 'rtl' : 'ltr'}>
                {/* Focusable when it scrolls, so a keyboard can scroll it; what it shows is hidden from screen readers, which read the list below. */}
                <div
                    ref={scroller}
                    className={cx('cvj-transcript', scrollback ? 'cvj-transcript-scroll' : 'cvj-transcript-fixed')}
                    {...(scrollback
                        ? {
                              tabIndex: 0,
                              role: 'region',
                              'aria-label': `${label}: transcript, scrollable`,
                              'aria-keyshortcuts': expandable ? 'Control+O' : undefined,
                          }
                        : { 'aria-hidden': true })}
                    onKeyDown={(event) => {
                        if (!expandable || !(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'o') return;
                        // The browser's own Ctrl+O (open a file) is taken over only while the terminal has the focus.
                        event.preventDefault();
                        setExpandAll((all) => !all);
                        setExpanded(new Set());
                    }}
                >
                    <div className="cvj-lines" aria-hidden onClick={expandable ? toggleBlock : undefined}>
                        {visible.map(({ line, key, toggle, marks }) => (
                            <LineView
                                key={key}
                                line={line}
                                toggle={toggle}
                                marks={marks}
                                dir={dir === 'auto' ? 'auto' : undefined}
                                blinkOn={line.tool?.state === 'running' ? frame.blinkOn : true}
                            />
                        ))}
                    </div>
                </div>
                <div aria-hidden>
                    <StatusLine frame={frame} />
                    {/* The row above the prompt: Claude Code's token counter, at its right. */}
                    <div className="cvj-gap">
                        {showTokens && frame.tokens !== undefined && (
                            <span className="cvj-tokens" data-testid="cvj-tokens">
                                {frame.tokens} tokens
                            </span>
                        )}
                    </div>
                </div>
                <div className="cvj-prompt" aria-hidden dir={dir === 'auto' ? 'auto' : undefined}>
                    <span className="cvj-gutter">❯</span>
                    <span className="cvj-input">
                        {frame.input}
                        <span className="cvj-cursor" style={frame.cursor ? undefined : { visibility: 'hidden' }}>
                            ▌
                        </span>
                    </span>
                </div>
            </div>
            {transcriptForScreenReaders && <ReadableTranscript lines={frame.committed} count={committedCount} />}
        </figure>
    );
};
