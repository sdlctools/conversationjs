import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { reactCode, type CodeForm, type CodeProps, type LogLoading } from '@conversationjs/react/code';
import { formatClock, Player, type HistoryMode } from '@conversationjs/react';
import { CodeEditor, type CodeEditorHandle } from './react-code/CodeEditor';
import { CodePreview } from './react-code/CodePreview';
import { VirtualFiles } from './react-code/runner';

/*
  React code: the code that shows a session as a terminal in your own React app, with its options, and a preview
  that runs it, the reader's edits included (docs/design/react-code.md). The log stays in this page: the preview reads
  it under the path the code names.
*/

declare const __SESSIONS_ENABLED__: boolean;
const SESSIONS_ENABLED = typeof __SESSIONS_ENABLED__ !== 'undefined' && __SESSIONS_ENABLED__;

type Source = { kind: 'sample' } | { kind: 'file'; file: File };

/** The log's session id (its file name in ~/.claude/projects), from its records; else its file name. */
const sessionIdOf = (text: string, fileName?: string): string => {
    for (const line of text.split('\n', 200)) {
        const id = /"sessionId"\s*:\s*"([^"]+)"/.exec(line)?.[1];
        if (id) return id;
    }
    return fileName?.replace(/\.jsonl?$/i, '') || 'session';
};

const HISTORY: { label: string; value: HistoryMode }[] = [
    { label: 'replay everything', value: 'animate' },
    { label: 'the last turn', value: 1 },
    { label: 'the last 3 turns', value: 3 },
    { label: 'show history at once', value: 'instant' },
];

const IDENTIFIER = /^[A-Z][A-Za-z0-9_]*$/;

/** How long the log plays with these options, in ms: the range of "Start at". */
const durationOf = (text: string, history: HistoryMode, showThinking: boolean): number => {
    const player = new Player({ history, showThinking, loop: false });
    player.write(text, { history: true });
    player.historyEnd();
    player.end();
    return player.duration;
};

export const ReactCodePage = () => {
    const [source, setSource] = useState<Source>({ kind: 'sample' });
    const [log, setLog] = useState<{ text: string; id: string } | null>(null);
    const [form, setForm] = useState<CodeForm>('player');
    const [load, setLoad] = useState<LogLoading>('url');
    const [folder, setFolder] = useState('conversations');
    const [session, setSession] = useState('');
    const [name, setName] = useState('SessionReplay');
    const [props, setProps] = useState<CodeProps>({});
    const [dragging, setDragging] = useState(false);

    // The log's text, and the session id the code names it by.
    useEffect(() => {
        let cancelled = false;
        const read = source.kind === 'sample' ? fetch(`${import.meta.env.BASE_URL}sample-session.jsonl`).then((r) => r.text()) : source.file.text();
        void read.then((text) => {
            if (!cancelled) setLog({ text, id: sessionIdOf(text, source.kind === 'file' ? source.file.name : undefined) });
        });
        return () => {
            cancelled = true;
        };
    }, [source]);

    const logPath = `${load === 'url' ? '/' : './'}${folder.replace(/^\.?\/+|\/+$/g, '')}${folder ? '/' : ''}${log?.id ?? 'session'}.jsonl`;
    const componentName = IDENTIFIER.test(name) ? name : form === 'live' ? 'LiveSession' : 'SessionReplay';
    const generated = useMemo(
        () => reactCode({ form, load, log: logPath, props, name: componentName, ...(session.trim() && { session: session.trim() }) }),
        [form, load, logPath, props, componentName, session],
    );

    // The page's files: the log, under the path the code names.
    const files = useMemo(() => new VirtualFiles(), []);
    const [filesRevision, setFilesRevision] = useState(0);
    useEffect(() => {
        if (!log) return;
        for (const path of files.paths) files.delete(path);
        files.set(logPath, log.text);
        setFilesRevision((n) => n + 1);
    }, [files, log, logPath]);

    // The editor's code: the generated code until the reader edits it; an option change regenerates it.
    const editor = useRef<CodeEditorHandle>(null);
    const [code, setCode] = useState(generated.code);
    useEffect(() => editor.current?.replace(generated.code), [generated.code]);
    const edited = code !== generated.code;

    const [copied, setCopied] = useState(false);
    const copy = async () => {
        await navigator.clipboard.writeText(code);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
    };
    const download = useMemo(() => URL.createObjectURL(new Blob([code], { type: 'text/plain' })), [code]);
    useEffect(() => () => URL.revokeObjectURL(download), [download]);

    const set = <K extends keyof CodeProps>(key: K, value: CodeProps[K]) => setProps((current) => ({ ...current, [key]: value }));
    const check = (
        key: 'loop' | 'chrome' | 'scrollback' | 'showTokens' | 'expandable' | 'autoPlay' | 'showThinking' | 'showRestart' | 'showSeekBar',
        label: string,
        initial: boolean,
    ) => (
        <label className="check">
            <input type="checkbox" checked={props[key] ?? initial} onChange={(e) => set(key, e.target.checked)} /> {label}
        </label>
    );
    const onDrop = (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        const file = event.dataTransfer.files[0];
        if (file) setSource({ kind: 'file', file });
    };

    const pickForm = (next: CodeForm) => {
        setForm(next);
        // The default name follows the form; a name of the reader's own stays.
        setName((current) => (current === 'SessionReplay' || current === 'LiveSession' ? (next === 'live' ? 'LiveSession' : 'SessionReplay') : current));
    };

    const live = form === 'live';
    const history = props.history ?? (live ? 1 : 'animate');
    const duration = useMemo(() => (log ? durationOf(log.text, history, props.showThinking ?? false) : 0), [log, history, props.showThinking]);
    const startAt = Math.min(props.startAt ?? 0, duration);
    return (
        <main className="app-main">
            <section
                className={`stage code-stage${dragging ? ' is-dragging' : ''}`}
                onDragOver={(e) => (e.preventDefault(), setDragging(true))}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
            >
                {live && !SESSIONS_ENABLED ? (
                    <div className="code-note" role="note">
                        <strong>The live form reads sessions from @conversationjs/server,</strong> and this dev server isn't serving them. Start it with{' '}
                        <code>npm run dev:sessions</code> to follow your own sessions (reading them is your choice), or try it on made-up ones:{' '}
                        <code>node scripts/simulate-session.mjs --dir /tmp/cvj-projects</code> with{' '}
                        <code>CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects npm run dev:sessions</code>.
                    </div>
                ) : log ? (
                    <CodePreview code={code} files={files} filesRevision={filesRevision} />
                ) : (
                    <p className="hint">Reading the log…</p>
                )}

                <div className="code-toolbar">
                    <span className="code-file">{generated.fileName}</span>
                    {edited && (
                        <span className="hint">
                            Edited by hand: changing an option writes the code again (Ctrl+Z brings your edits back).{' '}
                            <button type="button" className="link" onClick={() => editor.current?.replace(generated.code)}>
                                Reset to the options
                            </button>
                        </span>
                    )}
                    <span className="code-actions">
                        <button type="button" onClick={() => void copy()}>
                            {copied ? 'Copied' : 'Copy'}
                        </button>
                        <a className="button" href={download} download={generated.fileName}>
                            Download
                        </a>
                    </span>
                </div>
                <CodeEditor ref={editor} initial={generated.code} onChange={setCode} label={`The code of ${generated.fileName}`} />
                <div className="code-steps">
                    <code>{generated.install}</code>
                    {generated.logFile && (
                        <span className="hint">
                            Put the log at{' '}
                            <code>{generated.logFile.relativeTo === 'public' ? `public/${generated.logFile.path}` : generated.logFile.path}</code>
                            {generated.logFile.relativeTo === 'component'
                                ? `, next to ${generated.fileName} (Vite reads it with ?raw)`
                                : ' (the site serves it)'}
                            , and mask its secrets first: <code>npx conversationjs-redact</code>.
                        </span>
                    )}
                </div>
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
                    <p className="hint">The log stays in this browser. The code names it by its session id{log ? `, ${log.id}` : ''}.</p>
                </div>

                <h2>The code</h2>
                <div className="settings">
                    <label>
                        Form
                        <select value={form} onChange={(e) => pickForm(e.target.value as CodeForm)}>
                            <option value="player">TranscriptPlayer</option>
                            <option value="hook">hook + Terminal</option>
                            <option value="live">live session</option>
                        </select>
                    </label>
                    {live ? (
                        <label>
                            Session id
                            <input value={session} placeholder="the newest" onChange={(e) => setSession(e.target.value)} />
                        </label>
                    ) : (
                        <label>
                            The log
                            <select value={load} onChange={(e) => setLoad(e.target.value as LogLoading)}>
                                <option value="url">fetched (fromUrl)</option>
                                <option value="import">bundled (?raw)</option>
                            </select>
                        </label>
                    )}
                    {!live && (
                        <label>
                            Folder
                            <input value={folder} onChange={(e) => setFolder(e.target.value)} />
                        </label>
                    )}
                    <label>
                        Component
                        <input value={name} aria-invalid={!IDENTIFIER.test(name)} onChange={(e) => setName(e.target.value)} />
                    </label>
                </div>

                <h2>What to show</h2>
                <div className="settings">
                    <label>
                        History
                        <select value={HISTORY.findIndex((h) => h.value === history)} onChange={(e) => set('history', HISTORY[Number(e.target.value)]!.value)}>
                            {HISTORY.map((h, i) => (
                                <option key={h.label} value={i}>
                                    {h.label}
                                </option>
                            ))}
                        </select>
                    </label>
                    <label>
                        Speed
                        <select value={props.speed ?? 1} onChange={(e) => set('speed', Number(e.target.value))}>
                            {[0.5, 1, 2, 4].map((v) => (
                                <option key={v} value={v}>
                                    {v}×
                                </option>
                            ))}
                        </select>
                    </label>
                    {check('loop', 'Loop', false)}
                    {check('autoPlay', 'Play at once', true)}
                    {check('showThinking', 'Thinking', false)}
                    {check('showRestart', 'Restart button', false)}
                    {check('showSeekBar', 'Seek bar', false)}
                    {!live && (
                        <label className="wide">
                            Start at {formatClock(startAt)} of {formatClock(duration)}
                            <input
                                type="range"
                                min={0}
                                max={Math.max(1, duration)}
                                step={100}
                                value={startAt}
                                disabled={duration === 0}
                                onChange={(e) => set('startAt', Number(e.target.value))}
                            />
                        </label>
                    )}
                </div>

                <h2>How it looks</h2>
                <div className="settings">
                    <label>
                        Title
                        <input value={props.title ?? ''} placeholder="~/app — claude" onChange={(e) => set('title', e.target.value)} />
                    </label>
                    <label>
                        Rows
                        <input type="number" min={4} max={60} value={props.rows ?? 18} onChange={(e) => set('rows', Number(e.target.value) || 18)} />
                    </label>
                    <label>
                        Theme
                        <select value={props.theme ?? 'dark'} onChange={(e) => set('theme', e.target.value as 'dark' | 'light')}>
                            <option value="dark">dark</option>
                            <option value="light">light</option>
                        </select>
                    </label>
                    <label>
                        Direction
                        <select value={props.dir ?? 'ltr'} onChange={(e) => set('dir', e.target.value as 'ltr' | 'rtl' | 'auto')}>
                            <option value="ltr">left to right</option>
                            <option value="rtl">right to left</option>
                            <option value="auto">line by line</option>
                        </select>
                    </label>
                    {check('chrome', 'Title bar', true)}
                    {check('scrollback', 'Scrollback', true)}
                    {check('showTokens', 'Token counter', true)}
                    {check('expandable', 'Expandable tools', true)}
                </div>
            </aside>
        </main>
    );
};
