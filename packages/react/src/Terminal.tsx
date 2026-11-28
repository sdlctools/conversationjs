import { memo, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { formatDuration, formatTokens, lineText, type Frame, type Line, type Span } from '@conversationjs/core';

/*
  A frame drawn as Claude Code's terminal: the transcript (bottom-aligned,
  older lines leaving at the top — or scrollable), then, pinned below it,
  the status line, a gap and the prompt box, so the prompt never moves.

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
    /** Let the reader scroll back through the whole transcript (it follows new lines while scrolled to the bottom). */
    scrollback?: boolean;
    /** At most this many lines are kept in the DOM with `scrollback` (default 3000). */
    maxScrollback?: number;
    theme?: 'dark' | 'light';
    /** Buttons for the title bar. */
    actions?: ReactNode;
    /** Draw the window's title bar (default true). */
    chrome?: boolean;
    /** The accessible name of the terminal (default "Claude Code session"). */
    label?: string;
    /** Give screen readers the settled transcript as a list (default true). */
    transcriptForScreenReaders?: boolean;
    className?: string;
    style?: CSSProperties;
}

const cx = (...names: (string | false | undefined)[]) => names.filter(Boolean).join(' ');

const SpanView = ({ span }: { span: Span }) => (span.style ? <span className={`cvj-s-${span.style}`}>{span.text}</span> : <>{span.text}</>);

const Spans = ({ spans }: { spans: readonly Span[] }) => (
    <>
        {spans.map((span, index) => (
            <SpanView key={index} span={span} />
        ))}
    </>
);

const GUTTER: Partial<Record<Line['kind'], string>> = { prompt: '❯', text: '●', thinking: '∴', error: '●' };

/** One transcript line. Memoised: settled lines never change. */
export const LineView = memo(function LineView({ line, blinkOn }: { line: Line; blinkOn: boolean }) {
    const kind = line.kind;
    if (kind === 'blank') return <div className="cvj-line cvj-blank" />;
    if (kind === 'tool' && line.tool) {
        const { state, name } = line.tool;
        return (
            <div className={cx('cvj-line', 'cvj-tool', `cvj-tool-${state}`)} data-state={state}>
                <span className="cvj-gutter cvj-bullet" style={state === 'running' && !blinkOn ? { visibility: 'hidden' } : undefined}>
                    ●
                </span>
                <span>
                    <span className="cvj-tool-name">{name}</span>
                    {line.spans.length > 0 && (
                        <>
                            (<Spans spans={line.spans} />)
                        </>
                    )}
                </span>
            </div>
        );
    }
    if (kind === 'result') {
        return (
            <div className={cx('cvj-line', 'cvj-result', line.error && 'cvj-result-error')}>
                <span className="cvj-gutter">{line.first ? '⎿' : ''}</span>
                <span>
                    <Spans spans={line.spans} />
                </span>
            </div>
        );
    }
    if (kind === 'diff-add' || kind === 'diff-del' || kind === 'diff-ctx') {
        return (
            <div className={cx('cvj-line', 'cvj-diff', `cvj-${kind}`)}>
                <span className="cvj-lineno">{line.lineNo ?? ''}</span>
                <span className="cvj-sign">{kind === 'diff-add' ? '+' : kind === 'diff-del' ? '-' : ' '}</span>
                <span>
                    <Spans spans={line.spans} />
                </span>
            </div>
        );
    }
    if (kind === 'more' || kind === 'notice') {
        return (
            <div className={cx('cvj-line', `cvj-${kind}`)}>
                <Spans spans={line.spans} />
            </div>
        );
    }
    return (
        <div className={cx('cvj-line', `cvj-${kind}`, line.first && 'cvj-first')}>
            <span className="cvj-gutter">{line.first ? (GUTTER[kind] ?? '') : ''}</span>
            <span>
                <Spans spans={line.spans} />
            </span>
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
    rows = 18,
    scrollback = false,
    maxScrollback = 3000,
    theme = 'dark',
    actions,
    chrome = true,
    label = 'Claude Code session',
    transcriptForScreenReaders = true,
    className,
    style,
}: TerminalProps) => {
    const scroller = useRef<HTMLDivElement>(null);
    const stick = useRef(true);

    const committedCount = frame.committedCount;
    // Without scrollback only the last `rows` lines can be visible (each is at least a row).
    const keep = scrollback ? maxScrollback : rows;
    const fromCommitted = Math.max(0, committedCount - Math.max(0, keep - frame.transient.length));
    const visible: { line: Line; key: string }[] = [];
    for (let index = fromCommitted; index < committedCount; index += 1) visible.push({ line: frame.committed[index]!, key: `c${index}` });
    frame.transient.forEach((line, index) => visible.push({ line, key: `t${index}` }));

    useLayoutEffect(() => {
        const element = scroller.current;
        if (scrollback && element && stick.current) element.scrollTop = element.scrollHeight;
    }, [frame.key, scrollback]);

    return (
        <figure
            className={cx('cvj-terminal', `cvj-theme-${theme}`, className)}
            style={{ ...style, ['--cvj-rows' as string]: rows }}
            aria-label={label}
            data-cvj-status={frame.status.kind}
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
            <div className="cvj-screen" aria-hidden dir="ltr">
                <div
                    ref={scroller}
                    className={cx('cvj-transcript', scrollback ? 'cvj-transcript-scroll' : 'cvj-transcript-fixed')}
                    onScroll={(event) => {
                        const element = event.currentTarget;
                        stick.current = element.scrollTop + element.clientHeight >= element.scrollHeight - 8;
                    }}
                >
                    <div className="cvj-lines">
                        {visible.map(({ line, key }) => (
                            <LineView key={key} line={line} blinkOn={line.tool?.state === 'running' ? frame.blinkOn : true} />
                        ))}
                    </div>
                </div>
                <StatusLine frame={frame} />
                <div className="cvj-gap" />
                <div className="cvj-prompt">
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
