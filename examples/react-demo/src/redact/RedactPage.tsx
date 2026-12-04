import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { useColorScheme } from '@mui/material/styles';
import { formatClock, Terminal, useTranscriptPlayer, type RawRecord } from '@conversationjs/react';
import {
    exactPattern,
    handleRedact,
    redactInWorker,
    SECRET_RULES,
    type Drop,
    type Finding,
    type RedactResult,
    type WorkerRedactOptions,
} from '@conversationjs/redact';
import { FindingsTable, type FindingRow } from './FindingsTable';
import { commandFor, DEFAULT_CHOICES, toOptions, type RedactChoices } from './options';

/*
  Redact (`/redact`, CVJ-82, docs/design/redaction-page.md): open a session log, choose what to take out and what to
  mask, and see the result play and its findings listed, live. Everything happens in this browser: the log is read by
  the page and redacted in a Web Worker (in-thread where there are no workers, as in tests), never uploaded.
*/

type Source = { kind: 'sample' } | { kind: 'file'; file: File };

const SAMPLE = 'redact-sample.jsonl';

/** Redacts in a worker where the browser has them; in the page otherwise. */
const redact = (log: string, options: WorkerRedactOptions, signal: AbortSignal): Promise<RedactResult> => {
    if (typeof Worker === 'function') return redactInWorker(log, options, { signal });
    const reply = handleRedact({ log, options });
    return reply.ok ? Promise.resolve(reply.result) : Promise.reject(new Error(reply.message));
};

const sizeOf = (bytes: number) => (bytes < 1024 ? `${bytes} B` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`);
const bytesOf = (text: string) => new Blob([text]).size;

const DROP_LABELS: Record<Drop, string> = {
    thinking: "Claude's thinking",
    images: 'Images',
    'tool-results': 'Tool results (what commands printed, files read, diffs)',
    'tool-inputs': 'Tool inputs (commands, paths, edits)',
};

/** How long the page waits after a change before redacting again. */
const DEBOUNCE_MS = 150;

export const RedactPage = () => {
    const [source, setSource] = useState<Source>({ kind: 'sample' });
    const [original, setOriginal] = useState<string | null>(null);
    const [choices, setChoices] = useState<RedactChoices>(DEFAULT_CHOICES);
    const [result, setResult] = useState<RedactResult | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [working, setWorking] = useState(false);
    const [tab, setTab] = useState<'findings' | 'removed'>('findings');
    const [dragging, setDragging] = useState(false);
    const [selection, setSelection] = useState('');
    const [download, setDownload] = useState<string | null>(null);
    const terminalBox = useRef<HTMLDivElement>(null);
    const [startAt, setStartAt] = useState(0);
    const position = useRef(0);
    const toEnd = useRef(true);
    // Findings as last seen, by value: a kept value isn't found any more, but its row stays to be ticked again.
    const known = useRef(new Map<string, Finding>());
    const { mode, systemMode } = useColorScheme();
    const theme: 'dark' | 'light' = (mode === 'system' ? systemMode : mode) === 'light' ? 'light' : 'dark';
    const name = source.kind === 'sample' ? SAMPLE : source.file.name;

    // The log, read once per source.
    useEffect(() => {
        let cancelled = false;
        setOriginal(null);
        setResult(null);
        setStartAt(0);
        toEnd.current = true;
        known.current.clear();
        const read = source.kind === 'sample' ? fetch(`${import.meta.env.BASE_URL}${SAMPLE}`).then((response) => response.text()) : source.file.text();
        read.then(
            (text) => !cancelled && setOriginal(text),
            (reason: unknown) => !cancelled && setError(`Couldn't read ${name}: ${String(reason)}`),
        );
        return () => {
            cancelled = true;
        };
    }, [source, name]);

    // Redacted again on every change, the run before cancelled.
    const options = useMemo(() => toOptions(choices), [choices]);
    useEffect(() => {
        if (original === null) return;
        const controller = new AbortController();
        setWorking(true);
        const timer = setTimeout(() => {
            redact(original, options, controller.signal).then(
                (next) => {
                    for (const finding of next.findings) known.current.set(finding.value, finding);
                    if (!toEnd.current) setStartAt(position.current);
                    setResult(next);
                    setError(null);
                    setWorking(false);
                },
                (reason: unknown) => {
                    if (reason instanceof Error && reason.name === 'AbortError') return;
                    setError(reason instanceof Error ? reason.message : String(reason));
                    setWorking(false);
                },
            );
        }, DEBOUNCE_MS);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [original, options]);

    // The result, downloadable.
    useEffect(() => {
        if (!result) return setDownload(null);
        const url = URL.createObjectURL(new Blob([result.log], { type: 'application/x-ndjson' }));
        setDownload(url);
        return () => URL.revokeObjectURL(url);
    }, [result]);

    // A log opened shows whole (everything settled, to read); the player keeps its place when a choice changes. The
    // place is taken when a result arrives (startAt), not on every frame: a new startAt makes a new player.
    const controls = useTranscriptPlayer(result?.log ?? null, { autoPlay: false, startAt, reducedMotion: 'ignore' });
    position.current = controls.position;
    const { skipToEnd, duration: loaded } = controls;
    useEffect(() => {
        if (!toEnd.current || loaded <= 0) return;
        toEnd.current = false;
        skipToEnd();
    }, [loaded, skipToEnd]);

    // Text selected in the terminal, to mask.
    useEffect(() => {
        const update = () => {
            const selected = document.getSelection();
            const inside = selected && selected.rangeCount > 0 && terminalBox.current?.contains(selected.getRangeAt(0).commonAncestorContainer);
            setSelection(inside ? selected.toString().trim() : '');
        };
        document.addEventListener('selectionchange', update);
        return () => document.removeEventListener('selectionchange', update);
    }, []);

    const change = (patch: Partial<RedactChoices>) => setChoices((before) => ({ ...before, ...patch }));
    const toggleIn = <T,>(set: ReadonlySet<T>, item: T, on: boolean): Set<T> => {
        const next = new Set(set);
        if (on) next.add(item);
        else next.delete(item);
        return next;
    };
    const maskSelection = () => {
        if (!selection) return;
        change({ masks: [choices.masks.trim(), exactPattern(selection)].filter(Boolean).join('\n') });
        document.getSelection()?.removeAllRanges();
    };

    const rows: FindingRow[] = useMemo(() => {
        // A value just kept is listed as kept, even while the result that leaves it unmasked is on its way.
        const found = (result?.findings ?? []).filter((finding) => !choices.keep.has(finding.value)).map((finding): FindingRow => ({ finding, kept: false }));
        const kept = [...choices.keep].flatMap((value): FindingRow[] => {
            const finding = known.current.get(value);
            return finding ? [{ finding, kept: true }] : [];
        });
        return [...found, ...kept];
    }, [result, choices.keep]);

    const goTo = (finding: Finding) => {
        const line = result?.log.split('\n')[finding.first.line];
        if (!line || !controls.player) return undefined;
        let record: RawRecord;
        try {
            record = JSON.parse(line) as RawRecord;
        } catch {
            return undefined;
        }
        const at = controls.player.positionOf(record);
        return at === undefined ? undefined : () => (controls.pause(), controls.seek(at));
    };

    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file) setSource({ kind: 'file', file });
    };

    const values = result?.summary.reduce((sum, row) => sum + row.values, 0) ?? 0;
    const places = result?.summary.reduce((sum, row) => sum + row.matches, 0) ?? 0;
    const ruleCount = new Map(result?.summary.map((row) => [row.rule, row.matches]) ?? []);
    const { frame, duration } = controls;

    return (
        <div className="app-main">
            <section
                className={`stage redact-stage${dragging ? ' is-dragging' : ''}`}
                onDragOver={(event) => (event.preventDefault(), setDragging(true))}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
                aria-label="The redacted session"
            >
                <div ref={terminalBox}>
                    <Terminal frame={frame} title={`${name} (redacted)`} rows={20} scrollback theme={theme} />
                </div>
                <div className="transport">
                    <button type="button" className="primary" onClick={controls.toggle} disabled={!result}>
                        {controls.playing ? 'Pause' : 'Play'}
                    </button>
                    <input
                        type="range"
                        aria-label="Position"
                        min={0}
                        max={Math.max(1, duration)}
                        value={Math.min(controls.position, duration)}
                        onChange={(event) => controls.seek(Number(event.target.value))}
                    />
                    <span className="time">
                        {formatClock(controls.position)} / {formatClock(duration)}
                    </span>
                    <button type="button" onClick={maskSelection} disabled={!selection} title="Select text in the terminal, then mask it everywhere">
                        {selection ? `Mask “${selection.length > 24 ? `${selection.slice(0, 24)}…` : selection}”` : 'Mask the selected text'}
                    </button>
                </div>
                <p className="hint" role="status">
                    {original === null
                        ? `Reading ${name}…`
                        : working
                          ? 'Redacting…'
                          : result
                            ? `${sizeOf(bytesOf(original))} → ${sizeOf(bytesOf(result.log))} · ${values} ${values === 1 ? 'value' : 'values'} masked${places > values ? ` in ${places} places` : ''} · everything happens in this browser: the log is never uploaded.`
                            : ''}
                </p>
                {error && <p className="error">{error}</p>}

                <div className="redact-result">
                    <div role="tablist" aria-label="What was done" className="tabs">
                        <button type="button" role="tab" aria-selected={tab === 'findings'} onClick={() => setTab('findings')}>
                            Masked ({rows.filter((row) => !row.kept).length})
                        </button>
                        <button type="button" role="tab" aria-selected={tab === 'removed'} onClick={() => setTab('removed')}>
                            Taken out ({result?.removed.length ?? 0})
                        </button>
                    </div>
                    <div role="tabpanel">
                        {tab === 'findings' ? (
                            <FindingsTable rows={rows} onToggle={(value, mask) => change({ keep: toggleIn(choices.keep, value, !mask) })} onGo={goTo} />
                        ) : result && result.removed.length ? (
                            <ul className="removed">
                                {result.removed.map((row) => (
                                    <li key={row.what}>
                                        {row.count.toLocaleString('en')} {row.what}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="hint">Nothing taken out.</p>
                        )}
                    </div>
                </div>

                {result && download && (
                    <p>
                        <a className="button primary" href={download} download={name.replace(/\.jsonl?$/i, '') + '.redacted.jsonl'}>
                            Download {name.replace(/\.jsonl?$/i, '')}.redacted.jsonl
                        </a>{' '}
                        <span className="hint">Masking is best effort: read the result before you share it.</span>
                    </p>
                )}
                <h2>The same, as a command</h2>
                <pre className="command">
                    <code>{commandFor(choices, name)}</code>
                </pre>
            </section>

            <aside className="panel">
                <h2>Source</h2>
                <div className="sources">
                    <button type="button" className={source.kind === 'sample' ? 'active' : undefined} onClick={() => setSource({ kind: 'sample' })}>
                        A sample with secrets
                    </button>
                    <label className="button file-button">
                        Open a log…
                        <input
                            type="file"
                            accept=".jsonl,application/x-ndjson"
                            onChange={(event) => event.target.files?.[0] && setSource({ kind: 'file', file: event.target.files[0] })}
                        />
                    </label>
                </div>
                <p className="hint">Or drop a .jsonl on the page. It stays in this browser: nothing is uploaded.</p>

                <h2>Take out</h2>
                <div className="settings redact-choices">
                    <label className="check">
                        <input type="checkbox" checked={choices.viewableOnly} onChange={(event) => change({ viewableOnly: event.target.checked })} /> All the
                        player doesn't show (account ids, API requests, file backups)
                    </label>
                    {(Object.keys(DROP_LABELS) as Drop[]).map((drop) => (
                        <label className="check" key={drop}>
                            <input
                                type="checkbox"
                                checked={choices.drop.has(drop)}
                                onChange={(event) => change({ drop: toggleIn(choices.drop, drop, event.target.checked) })}
                            />{' '}
                            {DROP_LABELS[drop]}
                        </label>
                    ))}
                </div>

                <h2>Mask</h2>
                <div className="settings redact-choices">
                    <label className="check">
                        <input type="checkbox" checked={choices.emails} onChange={(event) => change({ emails: event.target.checked })} /> Email addresses
                        {choices.emails && ruleCount.get('email') ? ` (${ruleCount.get('email')})` : ''}
                    </label>
                    <label className="check">
                        <input type="checkbox" checked={choices.home} onChange={(event) => change({ home: event.target.checked })} /> Home folders, as ~
                        {choices.home && ruleCount.get('home') ? ` (${ruleCount.get('home')})` : ''}
                    </label>
                </div>
                <fieldset className="rules">
                    <legend>Secrets</legend>
                    {SECRET_RULES.map((rule) => (
                        <label className="check" key={rule.id} title={rule.description}>
                            <input
                                type="checkbox"
                                checked={!choices.rulesOff.has(rule.id)}
                                onChange={(event) => change({ rulesOff: toggleIn(choices.rulesOff, rule.id, !event.target.checked) })}
                            />{' '}
                            {rule.id}
                            {ruleCount.get(rule.id) ? ` (${ruleCount.get(rule.id)})` : ''}
                        </label>
                    ))}
                </fieldset>
                <label className="patterns">
                    Your own (one per line, a regular expression)
                    <textarea
                        rows={4}
                        value={choices.masks}
                        spellCheck={false}
                        placeholder={'Acme Shop\nproject-\\d+'}
                        onChange={(event) => change({ masks: event.target.value })}
                    />
                </label>
                <button type="button" onClick={() => setChoices(DEFAULT_CHOICES)}>
                    Reset the choices
                </button>
            </aside>
        </div>
    );
};

export default RedactPage;
