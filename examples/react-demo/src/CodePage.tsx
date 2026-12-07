import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { reactCode, type CodeForm, type CodeProps, type LogLoading } from '@conversationjs/react/code';
import type { HistoryMode } from '@conversationjs/react';
import { CDN_VERSION, elementCode, type ElementFramework } from '@conversationjs/element/code';
import { CodeEditor, type CodeEditorHandle } from './react-code/CodeEditor';
import { PreviewBridge } from './react-code/bridge';
import { CodePreview } from './react-code/CodePreview';
import { HtmlPreview } from './react-code/HtmlPreview';
import { PreviewTransport } from './react-code/PreviewTransport';
import { VirtualFiles } from './react-code/runner';

/*
  Get the code: the code that shows a session as a terminal in your own app, in plain HTML (the <conversation-player>
  element), React, Vue, Angular or Svelte, with its options, and a preview (docs/design/react-code.md and
  web-component.md). HTML and React run what the editor holds, the reader's edits included; Vue, Angular and Svelte
  would need their compilers in the page, so their code is shown, not run, and the preview shows the same player in
  plain HTML. The log stays in this page: the preview reads it under the path the code names. React offers both of
  its ways in: the React component, or <conversation-player> from React 19 (docs/design/react-element.md).
*/

type Framework = ElementFramework;
/** React's two ways in: the element (React 19 and later, the default), or `@conversationjs/react`'s component. */
type ReactWith = 'component' | 'element';
const REACT_WITH: { id: ReactWith; label: string }[] = [
    { id: 'element', label: 'Web Component · React 19+' },
    { id: 'component', label: 'React component · React 18+' },
];
const FRAMEWORKS: { id: Framework; label: string }[] = [
    { id: 'html', label: 'HTML' },
    { id: 'react', label: 'React' },
    { id: 'vue', label: 'Vue' },
    { id: 'angular', label: 'Angular' },
    { id: 'svelte', label: 'Svelte' },
];
/** The frameworks whose code the page runs. */
const RUNS = new Set<Framework>(['html', 'react']);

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

/** Which React each way in supports (docs/design/react-element.md), the one picked marked. */
const ReactVersions = ({ picked }: { picked: ReactWith }) => (
    <table className="findings react-versions">
        <caption className="visually-hidden">Which React versions each way in supports</caption>
        <thead>
            <tr>
                <th scope="col">Package</th>
                <th scope="col">React 18</th>
                <th scope="col">React 19 and later</th>
            </tr>
        </thead>
        <tbody>
            <tr className={picked === 'element' ? 'is-picked' : undefined}>
                <th scope="row">
                    <code>@conversationjs/element</code> (<code>{'<conversation-player>'}</code>)
                </th>
                <td>through a ref</td>
                <td>yes, as is</td>
            </tr>
            <tr className={picked === 'component' ? 'is-picked' : undefined}>
                <th scope="row">
                    <code>@conversationjs/react</code> (<code>{'<TranscriptPlayer>'}</code>)
                </th>
                <td>yes</td>
                <td>yes</td>
            </tr>
        </tbody>
    </table>
);

export const CodePage = () => {
    const [framework, setFramework] = useState<Framework>('html');
    const [reactWith, setReactWith] = useState<ReactWith>('element');
    const [cdn, setCdn] = useState(true);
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

    const react = framework === 'react';
    /** React's own components (as opposed to the element, in any framework, React 19 included). */
    const component = react && reactWith === 'component';
    // A bundled log is React's components' (Vite's ?raw); the element reads a URL.
    const bundled = component && load === 'import';
    const logPath = `${bundled ? './' : '/'}${folder.replace(/^\.?\/+|\/+$/g, '')}${folder ? '/' : ''}${log?.id ?? 'session'}.jsonl`;
    const componentName = IDENTIFIER.test(name) ? name : form === 'live' ? 'LiveSession' : 'SessionReplay';
    const sessionId = session.trim();
    const generated = useMemo(() => {
        if (component) return reactCode({ form, load, log: logPath, props, name: componentName, ...(sessionId && { session: sessionId }) });
        return elementCode({
            framework,
            log: logPath,
            ...(form === 'live' && { live: sessionId ? { session: sessionId } : {} }),
            props,
            name: componentName,
            cdn,
        });
    }, [component, framework, form, load, logPath, props, componentName, sessionId, cdn]);
    // Code the page can't run is previewed as the same player in plain HTML.
    const previewHtml = useMemo(
        () =>
            framework === 'html' || react
                ? null
                : elementCode({ framework: 'html', cdn: false, log: logPath, ...(form === 'live' && { live: sessionId ? { session: sessionId } : {} }), props })
                      .code,
        [framework, react, logPath, form, sessionId, props],
    );
    const runs = RUNS.has(framework);
    const setup = 'setup' in generated ? generated.setup : null;

    // The page's link to the preview's player; a new log starts the preview as its code says.
    const bridge = useMemo(() => new PreviewBridge(), []);
    useEffect(() => bridge.forget(), [bridge, log]);

    // The page's files: the log, under the path the code names. Made while rendering, not in an effect: a preview's
    // effects run before this page's, so its first run must already find the log (or its player fetches the path).
    const files = useMemo(() => {
        const made = new VirtualFiles();
        if (log) made.set(logPath, log.text);
        return made;
    }, [log, logPath]);

    // The editor's code: the generated code until the reader edits it; an option change regenerates it. Followed while
    // rendering (React's "adjusting state when a prop changes"), not in an effect: the preview must never run the code
    // from before the change (with the log just read, that code names the placeholder path, which a static host 404s).
    const editor = useRef<CodeEditorHandle>(null);
    const [code, setCode] = useState(generated.code);
    const [codeFor, setCodeFor] = useState(generated.code);
    if (codeFor !== generated.code) {
        setCodeFor(generated.code);
        setCode(generated.code);
    }
    useEffect(() => editor.current?.replace(generated.code), [generated.code]);
    const edited = runs && code !== generated.code;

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
        key: 'loop' | 'chrome' | 'scrollback' | 'showTokens' | 'expandable' | 'autoPlay' | 'showThinking' | 'showRestart' | 'showControls',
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

    const pickFramework = (next: Framework) => {
        setFramework(next);
        // The hook form is React's components'; elsewhere it's a log file.
        if ((next !== 'react' || reactWith === 'element') && form === 'hook') setForm('player');
    };

    const pickReactWith = (next: ReactWith) => {
        setReactWith(next);
        if (next === 'element' && form === 'hook') setForm('player');
    };

    const pickForm = (next: CodeForm) => {
        setForm(next);
        // The default name follows the form; a name of the reader's own stays.
        setName((current) => (current === 'SessionReplay' || current === 'LiveSession' ? (next === 'live' ? 'LiveSession' : 'SessionReplay') : current));
    };

    const live = form === 'live';
    const history = props.history ?? (live ? 1 : 'animate');
    return (
        <div className="app-main">
            <section
                className={`stage code-stage${dragging ? ' is-dragging' : ''}`}
                onDragOver={(e) => (e.preventDefault(), setDragging(true))}
                onDragLeave={() => setDragging(false)}
                onDrop={onDrop}
            >
                <div className="code-frameworks" role="tablist" aria-label="The code's framework">
                    {FRAMEWORKS.map(({ id, label }) => (
                        <button
                            key={id}
                            type="button"
                            role="tab"
                            aria-selected={framework === id}
                            className={framework === id ? 'active' : undefined}
                            onClick={() => pickFramework(id)}
                        >
                            {label}
                        </button>
                    ))}
                </div>
                {!runs && (
                    <p className="hint" role="note">
                        The {FRAMEWORKS.find((f) => f.id === framework)!.label} code is shown, not run: the preview is the same player in plain HTML, with the
                        same options.
                    </p>
                )}
                {live && !SESSIONS_ENABLED ? (
                    <div className="code-note" role="note">
                        <strong>The live form reads sessions from @conversationjs/server,</strong> and this dev server isn't serving them. Start it with{' '}
                        <code>npm run dev:sessions</code> to follow your own sessions (reading them is your choice), or try it on made-up ones:{' '}
                        <code>node scripts/simulate-session.mjs --dir /tmp/cvj-projects</code> with{' '}
                        <code>CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects npm run dev:sessions</code>.
                    </div>
                ) : log ? (
                    react ? (
                        <CodePreview code={code} files={files} bridge={bridge} />
                    ) : (
                        <HtmlPreview html={previewHtml ?? code} files={files} bridge={bridge} />
                    )
                ) : (
                    <p className="hint">Reading the log…</p>
                )}

                {react && (
                    <>
                        <div className="code-frameworks code-react-with" role="group" aria-label="React's way in">
                            {REACT_WITH.map(({ id, label }) => (
                                <button
                                    key={id}
                                    type="button"
                                    aria-pressed={reactWith === id}
                                    className={reactWith === id ? 'active' : undefined}
                                    onClick={() => pickReactWith(id)}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        <ReactVersions picked={reactWith} />
                    </>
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
                <CodeEditor
                    ref={editor}
                    initial={generated.code}
                    onChange={setCode}
                    label={`The code of ${generated.fileName}`}
                    language={framework === 'react' || framework === 'angular' ? 'tsx' : 'html'}
                    readOnly={!runs}
                />
                <div className="code-steps">
                    {generated.install ? (
                        <code>{generated.install}</code>
                    ) : (
                        <span className="hint">No install: the script tag loads the element from jsDelivr (release line {CDN_VERSION}).</span>
                    )}
                    {setup && (
                        <div className="code-setup">
                            <span className="hint">Once, in {setup.file}:</span>
                            <pre>{setup.code}</pre>
                        </div>
                    )}
                    {generated.logFile && (
                        <span className="hint">
                            Put the log at{' '}
                            <code>{generated.logFile.relativeTo === 'public' ? `public/${generated.logFile.path}` : generated.logFile.path}</code>
                            {'relativeTo' in generated.logFile && generated.logFile.relativeTo === 'component'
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

                <h2>Preview</h2>
                <PreviewTransport
                    bridge={bridge}
                    startAt={props.startAt ?? 0}
                    onStartAt={(ms) => set('startAt', ms || undefined)}
                    {...(live && !SESSIONS_ENABLED && { idle: 'The live form has no preview without the dev server’s sessions (see the note).' })}
                />

                <h2>The code</h2>
                <div className="settings">
                    <label>
                        Form
                        <select value={form} onChange={(e) => pickForm(e.target.value as CodeForm)}>
                            {component ? (
                                <>
                                    <option value="player">TranscriptPlayer</option>
                                    <option value="hook">hook + Terminal</option>
                                </>
                            ) : (
                                <option value="player">a log file</option>
                            )}
                            <option value="live">live session</option>
                        </select>
                    </label>
                    {live ? (
                        <label>
                            Session id
                            <input value={session} placeholder="the newest" onChange={(e) => setSession(e.target.value)} />
                        </label>
                    ) : component ? (
                        <label>
                            The log
                            <select value={load} onChange={(e) => setLoad(e.target.value as LogLoading)}>
                                <option value="url">fetched (fromUrl)</option>
                                <option value="import">bundled (?raw)</option>
                            </select>
                        </label>
                    ) : framework === 'html' ? (
                        <label className="check">
                            <input type="checkbox" checked={cdn} onChange={(e) => setCdn(e.target.checked)} /> From the CDN
                        </label>
                    ) : null}
                    {!live && (
                        <label>
                            Folder
                            <input value={folder} onChange={(e) => setFolder(e.target.value)} />
                        </label>
                    )}
                    {framework !== 'html' && (
                        <label>
                            Component
                            <input value={name} aria-invalid={!IDENTIFIER.test(name)} onChange={(e) => setName(e.target.value)} />
                        </label>
                    )}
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
                    {/* The hook form draws its own buttons: the controls are TranscriptPlayer's and the element's. */}
                    {form !== 'hook' && check('showControls', 'Controls (search)', false)}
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
        </div>
    );
};
