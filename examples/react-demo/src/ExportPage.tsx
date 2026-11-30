import { useState, type DragEvent } from 'react';
import { useGifExport, type GifExportState } from '@conversationjs/react';
import { redactLog, type RuleCount } from '@conversationjs/redact';
import { ExportPreview } from './ExportPreview';

/*
  Export GIF: a session log → an animated GIF, in the browser (nothing is uploaded). The options are the export's
  (docs/design/export.md); "Mask secrets first" runs @conversationjs/redact on the log before it is drawn.
*/

type Source = { kind: 'sample' } | { kind: 'file'; file: File };

const sizeOf = (bytes: number) => (bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
const minutes = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${(ms / 60_000).toFixed(1)} min`);

const Status = ({ state }: { state: GifExportState }) => {
    if (state.status === 'running') {
        const { phase, done, total, bytes } = state.progress;
        return (
            <div className="export-progress" role="status">
                <progress max={Math.max(1, total)} value={phase === 'encoding' ? done : 0} />
                <span>
                    {phase === 'encoding' ? `Encoding: ${done} of ${total} segments, ${sizeOf(bytes)}` : phase === 'planning' ? 'Planning…' : 'Loading fonts…'}
                </span>
            </div>
        );
    }
    if (state.status === 'cancelled') return <p className="hint">Cancelled.</p>;
    if (state.status === 'error') return <p className="error">{state.error.message}</p>;
    return null;
};

export const ExportPage = () => {
    const [source, setSource] = useState<Source>({ kind: 'sample' });
    const [mask, setMask] = useState(true);
    const [masked, setMasked] = useState<RuleCount[] | null>(null);
    const [turns, setTurns] = useState('30');
    const [renderer, setRenderer] = useState<'atlas' | 'canvas'>('atlas');
    const [dir, setDir] = useState<'ltr' | 'rtl' | 'auto'>('ltr');
    const [theme, setTheme] = useState<'dark' | 'light'>('dark');
    const [font, setFont] = useState<'dejavu-sans-mono' | 'jetbrains-mono'>('dejavu-sans-mono');
    const [cols, setCols] = useState(100);
    const [rows, setRows] = useState(22);
    const [fontSize, setFontSize] = useState(14);
    const [speed, setSpeed] = useState(1);
    const [titleBar, setTitleBar] = useState(true);
    const [dragging, setDragging] = useState(false);
    const { state, start, cancel, reset } = useGifExport();
    const running = state.status === 'running';
    const name = source.kind === 'sample' ? 'sample-session' : source.file.name.replace(/\.jsonl?$/i, '');

    const run = async () => {
        const text = source.kind === 'sample' ? await (await fetch(`${import.meta.env.BASE_URL}sample-session.jsonl`)).text() : await source.file.text();
        const prepared = mask ? redactLog(text) : { log: text, summary: null };
        setMasked(prepared.summary);
        await start(prepared.log, {
            turns: turns === 'all' ? 'all' : Math.max(1, Number(turns) || 30),
            renderer,
            dir,
            theme,
            font,
            cols,
            rows,
            fontSize,
            chrome: titleBar,
            title: `${name} — claude`,
            player: { speed },
        });
    };
    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file) setSource({ kind: 'file', file });
    };

    return (
        <main className="app-main">
            <section
                className={`stage export-stage${dragging ? ' is-dragging' : ''}`}
                onDragOver={(e) => (e.preventDefault(), setDragging(true))}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
            >
                {state.status === 'done' ? (
                    <figure className="export-result">
                        <img src={state.url} alt={`The session ${name}, exported as an animated GIF`} width={state.result.width} height={state.result.height} />
                        <figcaption>
                            <a className="button primary" href={state.url} download={`${name}.gif`}>
                                Download {name}.gif
                            </a>
                            <span>
                                {sizeOf(state.result.bytes)} · {state.result.frames.toLocaleString('en')} frames · {state.result.width}×{state.result.height} ·{' '}
                                {state.result.animated === state.result.turns
                                    ? `all ${state.result.turns} turns`
                                    : `the last ${state.result.animated} of ${state.result.turns} turns`}{' '}
                                · {minutes(state.result.durationMs)}
                            </span>
                            {state.result.missing.length > 0 && (
                                <span className="hint">Drawn as boxes (no font has them): {state.result.missing.join(' ')}</span>
                            )}
                            {masked && (
                                <span className="hint">
                                    {masked.length ? `Masked: ${masked.map((r) => `${r.rule} ×${r.matches}`).join(', ')}` : 'No secrets found to mask.'}
                                </span>
                            )}
                        </figcaption>
                    </figure>
                ) : (
                    <>
                        <ExportPreview
                            options={{ renderer, dir, theme, font, fontSize, cols, rows, chrome: titleBar, title: `${name} — claude` }}
                            source={source.kind === 'sample' ? 'sample-session.jsonl' : source.file.name}
                            onFile={(file) => setSource({ kind: 'file', file })}
                        />
                        <p className="hint">Everything happens in this browser: the log is never uploaded. The terminal above is drawn as the GIF will be.</p>
                        <Status state={state} />
                    </>
                )}
                <div className="transport">
                    {running ? (
                        <button type="button" onClick={cancel}>
                            Cancel
                        </button>
                    ) : (
                        <button type="button" className="primary" onClick={() => void run()}>
                            {state.status === 'done' ? 'Export again' : 'Export GIF'}
                        </button>
                    )}
                    {state.status === 'done' && (
                        <button type="button" onClick={reset}>
                            Clear
                        </button>
                    )}
                    <span className="time">{source.kind === 'sample' ? 'The sample session' : source.file.name}</span>
                </div>
                {state.status === 'done' && <Status state={state} />}
            </section>

            <aside className="panel">
                <h2>Source</h2>
                <div className="sources">
                    <button type="button" className={source.kind === 'sample' ? 'active' : undefined} onClick={() => setSource({ kind: 'sample' })}>
                        The sample session
                    </button>
                    <label className="button file-button">
                        Choose a log…
                        <input
                            type="file"
                            accept=".jsonl,application/x-ndjson"
                            onChange={(e) => e.target.files?.[0] && setSource({ kind: 'file', file: e.target.files[0] })}
                        />
                    </label>
                    <label className="check">
                        <input type="checkbox" checked={mask} onChange={(e) => setMask(e.target.checked)} /> Mask secrets first
                    </label>
                </div>

                <h2>What to show</h2>
                <div className="settings">
                    <label>
                        Turns
                        <select value={['1', '3', '10', '30', 'all'].includes(turns) ? turns : '30'} onChange={(e) => setTurns(e.target.value)}>
                            <option value="1">the last 1</option>
                            <option value="3">the last 3</option>
                            <option value="10">the last 10</option>
                            <option value="30">the last 30</option>
                            <option value="all">all</option>
                        </select>
                    </label>
                    <label>
                        Speed
                        <select value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                            {[1, 2, 4].map((v) => (
                                <option key={v} value={v}>
                                    {v}×
                                </option>
                            ))}
                        </select>
                    </label>
                </div>

                <h2>How it looks</h2>
                <div className="settings">
                    <label>
                        Renderer
                        <select value={renderer} onChange={(e) => setRenderer(e.target.value as 'atlas' | 'canvas')}>
                            <option value="atlas">atlas (the same everywhere)</option>
                            <option value="canvas">canvas (the browser's text)</option>
                        </select>
                    </label>
                    <label>
                        Direction
                        <select value={dir} onChange={(e) => setDir(e.target.value as 'ltr' | 'rtl' | 'auto')}>
                            <option value="ltr">left to right</option>
                            <option value="rtl">right to left</option>
                            <option value="auto">line by line</option>
                        </select>
                    </label>
                    <label>
                        Font
                        <select value={font} onChange={(e) => setFont(e.target.value as 'dejavu-sans-mono' | 'jetbrains-mono')}>
                            <option value="dejavu-sans-mono">DejaVu Sans Mono</option>
                            <option value="jetbrains-mono">JetBrains Mono</option>
                        </select>
                    </label>
                    <label>
                        Font size
                        <input type="number" min={8} max={24} value={fontSize} onChange={(e) => setFontSize(Number(e.target.value) || 14)} />
                    </label>
                    <label>
                        Columns
                        <input type="number" min={40} max={200} value={cols} onChange={(e) => setCols(Number(e.target.value) || 100)} />
                    </label>
                    <label>
                        Rows
                        <input type="number" min={6} max={60} value={rows} onChange={(e) => setRows(Number(e.target.value) || 22)} />
                    </label>
                    <label className="check">
                        <input type="checkbox" checked={theme === 'light'} onChange={(e) => setTheme(e.target.checked ? 'light' : 'dark')} /> Light theme
                    </label>
                    <label className="check">
                        <input type="checkbox" checked={titleBar} onChange={(e) => setTitleBar(e.target.checked)} /> Title bar
                    </label>
                </div>
                <p className="hint">A GIF grows with every line printed: a few turns make a few MB, a whole working session tens of MB.</p>
            </aside>
        </main>
    );
};
