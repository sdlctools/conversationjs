import { lazy, Suspense, useEffect, useMemo, useState, type DragEvent } from 'react';
import { StatsPanel } from './StatsPanel';
import { ExportPage } from './ExportPage';
import {
    fromEventSource,
    useLiveSessions,
    useTranscriptClient,
    type SessionState,
    type TranscriptClient,
    fromFile,
    fromFileHandle,
    fromUrl,
    Terminal,
    TranscriptPlayer,
    useTranscriptPlayer,
    type HistoryMode,
    type TranscriptSource,
} from '@conversationjs/react';

/*
  The example app: pick a Claude Code session log — the bundled sample, one
  of your own sessions (followed live through the dev server's tail
  endpoint), a file (read once, or followed as it grows), or a URL — and
  watch it play. The left column is `useTranscriptPlayer` + `Terminal` with
  custom controls; further down, the drop-in `<TranscriptPlayer>`.
*/

type Choice =
    | { kind: 'sample' }
    | { kind: 'session'; id: string; title: string }
    | { kind: 'file'; file: File }
    | { kind: 'handle'; handle: FileSystemFileHandle }
    | { kind: 'url'; url: string; follow: boolean };

declare global {
    interface Window {
        showOpenFilePicker?: (options?: { types?: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle[]>;
    }
    interface DataTransferItem {
        getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>;
    }
}

/** The conversation server the Vite plugin mounts (vite.config.ts): its multiplexed WebSocket. */
const LIVE = '/__conversationjs/v1/ws';
/** Set by vite.config.ts: true only under `npm run dev:sessions`, the opt-in to reading your sessions. */
declare const __SESSIONS_ENABLED__: boolean;
const SESSIONS_ENABLED = typeof __SESSIONS_ENABLED__ !== 'undefined' && __SESSIONS_ENABLED__;
const canFollowFiles = typeof window !== 'undefined' && typeof window.showOpenFilePicker === 'function';

const sourceFor = (choice: Choice, client: TranscriptClient | null): TranscriptSource | null => {
    switch (choice.kind) {
        case 'sample':
            return fromUrl(`${import.meta.env.BASE_URL}sample-session.jsonl`);
        case 'session':
            // One WebSocket for the list and every session opened; a reconnect resumes where it stopped.
            // From its last three turns (a long session isn't downloaded whole; the stats say their totals are partial), with its
            // sub-agents' work drawn under their calls.
            return client ? client.open(choice.id, { from: { turns: -3 }, subagents: true }) : null;
        case 'file':
            return fromFile(choice.file);
        case 'handle':
            return fromFileHandle(choice.handle, { interval: 700 });
        case 'url':
            return fromUrl(choice.url, { follow: choice.follow });
    }
};

const labelFor = (choice: Choice): string => {
    switch (choice.kind) {
        case 'sample':
            return '~/stepline — claude';
        case 'session':
            return choice.title;
        case 'file':
            return choice.file.name;
        case 'handle':
            return `${choice.handle.name} (following)`;
        case 'url':
            return choice.url;
    }
};

const clock = (ms: number) => {
    const s = Math.floor(ms / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const ago = (mtime: number) => {
    const s = Math.round((Date.now() - mtime) / 1000);
    if (s < 60) return `${s}s ago`;
    if (s < 3600) return `${Math.round(s / 60)}m ago`;
    if (s < 86400) return `${Math.round(s / 3600)}h ago`;
    return `${Math.round(s / 86400)}d ago`;
};

const STATE_LABEL: Record<SessionState, string> = {
    working: 'Working: a turn is open',
    waiting: 'Waiting for its user: the last turn ended',
    idle: 'Idle',
};

const HISTORY_OPTIONS: { label: string; value: HistoryMode }[] = [
    { label: 'Replay everything', value: 'animate' },
    { label: 'Replay the last turn', value: 1 },
    { label: 'Replay the last 3 turns', value: 3 },
    { label: 'Show history at once', value: 'instant' },
];

// The React code page brings a compiler and an editor: loaded when it's opened, not with the player.
const ReactCodePage = lazy(() => import('./ReactCodePage').then((module) => ({ default: module.ReactCodePage })));

type View = 'player' | 'export' | 'react';
const viewOf = (hash: string): View => (hash === '#export' ? 'export' : hash === '#react' ? 'react' : 'player');

export const App = () => {
    const [choice, setChoice] = useState<Choice>({ kind: 'sample' });
    const [speed, setSpeed] = useState(1);
    const [historyIndex, setHistoryIndex] = useState(0);
    const [loop, setLoop] = useState(true);
    const [showThinking, setShowThinking] = useState(false);
    const [scrollback, setScrollback] = useState(true);
    const [rows, setRows] = useState(22);
    const [theme, setTheme] = useState<'dark' | 'light'>('dark');
    const [dir, setDir] = useState<'ltr' | 'rtl' | 'auto'>('ltr');
    const [view, setView] = useState(() => viewOf(typeof location === 'undefined' ? '' : location.hash));
    useEffect(() => {
        const onHash = () => setView(viewOf(location.hash));
        window.addEventListener('hashchange', onHash);
        return () => window.removeEventListener('hashchange', onHash);
    }, []);
    const [url, setUrl] = useState('');
    const [followUrl, setFollowUrl] = useState(false);
    const [dragging, setDragging] = useState(false);
    const client = useTranscriptClient(SESSIONS_ENABLED ? LIVE : null, { catalogLimit: 40 });
    const { sessions, state: connection } = useLiveSessions(client);

    const source = useMemo(() => sourceFor(choice, client), [choice, client]);
    const history = HISTORY_OPTIONS[historyIndex]!.value;
    const controls = useTranscriptPlayer(source, { speed, history, loop, showThinking, stats: true });
    const { frame, status, meta, position, duration, live } = controls;

    const sample = useMemo(() => fromUrl(`${import.meta.env.BASE_URL}sample-session.jsonl`), []);

    const pick = (next: Choice, nextHistory?: number) => {
        if (nextHistory !== undefined) setHistoryIndex(nextHistory);
        setChoice(next);
    };

    const openToFollow = async () => {
        const [handle] =
            (await window.showOpenFilePicker?.({ types: [{ description: 'Claude Code session log', accept: { 'application/x-ndjson': ['.jsonl'] } }] })) ?? [];
        if (handle) pick({ kind: 'handle', handle }, 1);
    };

    const onDrop = async (event: DragEvent) => {
        event.preventDefault();
        setDragging(false);
        const item = [...event.dataTransfer.items].find((entry) => entry.kind === 'file');
        if (!item) return;
        const file = item.getAsFile();
        const handle = await item.getAsFileSystemHandle?.();
        if (handle && handle.kind === 'file') pick({ kind: 'handle', handle: handle as FileSystemFileHandle }, 1);
        else if (file) pick({ kind: 'file', file }, 0);
    };

    const seekable = !live || status === 'ended';

    return (
        <div className={`app app-${theme}`}>
            <header className="app-header">
                <h1>
                    conversation<span>js</span>
                </h1>
                <p>Claude Code session logs, replayed as a live terminal — a finished session, or one still being written.</p>
                <nav className="views">
                    <a href="#" className={view === 'player' ? 'active' : undefined}>
                        Player
                    </a>
                    <a href="#export" className={view === 'export' ? 'active' : undefined}>
                        Export GIF
                    </a>
                    <a href="#react" className={view === 'react' ? 'active' : undefined}>
                        React code
                    </a>
                </nav>
            </header>

            {view === 'export' ? (
                <ExportPage />
            ) : view === 'react' ? (
                <Suspense fallback={<p className="hint">Loading the React code page…</p>}>
                    <ReactCodePage />
                </Suspense>
            ) : (
                <>
                    <main className="app-main">
                        <section
                            className="stage"
                            onDragOver={(event) => (event.preventDefault(), setDragging(true))}
                            onDragLeave={() => setDragging(false)}
                            onDrop={onDrop}
                        >
                            <Terminal
                                frame={frame}
                                title={labelFor(choice)}
                                rows={rows}
                                scrollback={scrollback}
                                theme={theme}
                                dir={dir}
                                className={dragging ? 'is-dragging' : undefined}
                            />

                            <div className="transport">
                                <button type="button" onClick={controls.toggle} className="primary">
                                    {controls.playing ? 'Pause' : 'Play'}
                                </button>
                                <button type="button" onClick={controls.restart}>
                                    Restart
                                </button>
                                <button type="button" onClick={controls.skipToEnd}>
                                    Skip to now
                                </button>
                                <input
                                    type="range"
                                    aria-label="Position"
                                    min={0}
                                    max={Math.max(1, duration)}
                                    value={Math.min(position, duration)}
                                    disabled={!seekable}
                                    onChange={(event) => controls.seek(Number(event.target.value))}
                                />
                                <span className="time">
                                    {clock(position)} / {clock(duration)}
                                </span>
                                <span className={`chip chip-${status}`}>
                                    {live && status === 'waiting' ? 'live · waiting' : live && status === 'playing' ? 'live' : status}
                                </span>
                            </div>
                            {controls.error !== undefined && <p className="error">{String(controls.error)}</p>}
                            {controls.stats && <StatsPanel now={controls.stats.now} total={controls.stats.total} />}

                            <dl className="meta">
                                {meta.title && (
                                    <>
                                        <dt>Title</dt>
                                        <dd>{meta.title}</dd>
                                    </>
                                )}
                                {meta.cwd && (
                                    <>
                                        <dt>Directory</dt>
                                        <dd>{meta.cwd}</dd>
                                    </>
                                )}
                                {meta.gitBranch && (
                                    <>
                                        <dt>Branch</dt>
                                        <dd>{meta.gitBranch}</dd>
                                    </>
                                )}
                                {meta.model && (
                                    <>
                                        <dt>Model</dt>
                                        <dd>{meta.model}</dd>
                                    </>
                                )}
                                <dt>Events</dt>
                                <dd>{controls.player?.events.length ?? 0}</dd>
                            </dl>
                        </section>

                        <aside className="panel">
                            <h2>Source</h2>
                            <div className="sources">
                                <button type="button" className={choice.kind === 'sample' ? 'active' : ''} onClick={() => pick({ kind: 'sample' }, 0)}>
                                    Bundled sample
                                </button>
                                <label className="file-button">
                                    Open a .jsonl file…
                                    <input
                                        type="file"
                                        accept=".jsonl,application/x-ndjson,application/json"
                                        onChange={(event) => event.target.files?.[0] && pick({ kind: 'file', file: event.target.files[0] }, 0)}
                                    />
                                </label>
                                <button
                                    type="button"
                                    onClick={openToFollow}
                                    disabled={!canFollowFiles}
                                    title={canFollowFiles ? '' : 'Needs the File System Access API (Chrome, Edge)'}
                                >
                                    Follow a file as it grows…
                                </button>
                                <p className="hint">…or drop a .jsonl file on the terminal.</p>
                                <form
                                    className="url-form"
                                    onSubmit={(event) => {
                                        event.preventDefault();
                                        if (url.trim()) pick({ kind: 'url', url: url.trim(), follow: followUrl }, followUrl ? 1 : 0);
                                    }}
                                >
                                    <input
                                        type="url"
                                        placeholder="https://…/session.jsonl"
                                        value={url}
                                        onChange={(event) => setUrl(event.target.value)}
                                        aria-label="Log URL"
                                    />
                                    <label>
                                        <input type="checkbox" checked={followUrl} onChange={(event) => setFollowUrl(event.target.checked)} /> follow
                                    </label>
                                    <button type="submit">Load</button>
                                </form>
                            </div>

                            <h2>
                                Your Claude Code sessions{' '}
                                {SESSIONS_ENABLED && (
                                    <span className={`connection connection-${connection}`} data-testid="connection">
                                        {connection === 'open' ? 'live' : connection}
                                    </span>
                                )}
                            </h2>
                            {!SESSIONS_ENABLED && (
                                <p className="hint" data-testid="sessions-off">
                                    Off. Reading your sessions from <code>~/.claude/projects</code> needs your consent: restart with{' '}
                                    <code>npm run dev:sessions</code>. They are then served to this machine only, never in a build.
                                </p>
                            )}
                            {SESSIONS_ENABLED && connection === 'open' && sessions.length === 0 && <p className="hint">No sessions in ~/.claude/projects.</p>}
                            <ul className="sessions" data-testid="sessions">
                                {sessions.map((session) => {
                                    const active = choice.kind === 'session' && choice.id === session.id;
                                    return (
                                        <li key={session.id}>
                                            <button
                                                type="button"
                                                className={active ? 'active' : ''}
                                                data-state={session.state}
                                                onClick={() => pick({ kind: 'session', id: session.id, title: session.title ?? session.id }, 1)}
                                            >
                                                <span className="session-title">
                                                    <span
                                                        className={`state state-${session.state}`}
                                                        title={STATE_LABEL[session.state]}
                                                        aria-label={STATE_LABEL[session.state]}
                                                    />
                                                    {session.title ?? session.id.slice(0, 8)}
                                                    {session.kind === 'headless' && <span className="tag">headless</span>}
                                                </span>
                                                <span className="session-sub">
                                                    {(session.cwd ?? session.project).replace(/^\/home\/[^/]+/, '~')} · {ago(session.mtime)} ·{' '}
                                                    {Math.round(session.size / 1024)} KB
                                                </span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>

                            <h2>Playback</h2>
                            <div className="settings">
                                <label>
                                    Speed
                                    <select value={speed} onChange={(event) => setSpeed(Number(event.target.value))}>
                                        {[0.5, 1, 2, 4, 8, 16].map((value) => (
                                            <option key={value} value={value}>
                                                {value}×
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    History
                                    <select value={historyIndex} onChange={(event) => setHistoryIndex(Number(event.target.value))}>
                                        {HISTORY_OPTIONS.map((option, index) => (
                                            <option key={option.label} value={index}>
                                                {option.label}
                                            </option>
                                        ))}
                                    </select>
                                </label>
                                <label>
                                    Rows
                                    <input type="number" min={6} max={60} value={rows} onChange={(event) => setRows(Number(event.target.value) || 18)} />
                                </label>
                                <label className="check">
                                    <input type="checkbox" checked={loop} onChange={(event) => setLoop(event.target.checked)} /> Loop a finished log
                                </label>
                                <label className="check">
                                    <input type="checkbox" checked={showThinking} onChange={(event) => setShowThinking(event.target.checked)} /> Show thinking
                                </label>
                                <label className="check">
                                    <input type="checkbox" checked={scrollback} onChange={(event) => setScrollback(event.target.checked)} /> Scrollback
                                </label>
                                <label className="check">
                                    <input
                                        type="checkbox"
                                        checked={theme === 'light'}
                                        onChange={(event) => setTheme(event.target.checked ? 'light' : 'dark')}
                                    />{' '}
                                    Light theme
                                </label>
                                <label>
                                    Direction
                                    <select value={dir} onChange={(event) => setDir(event.target.value as 'ltr' | 'rtl' | 'auto')}>
                                        <option value="ltr">left to right</option>
                                        <option value="rtl">right to left</option>
                                        <option value="auto">line by line</option>
                                    </select>
                                </label>
                            </div>
                        </aside>
                    </main>

                    <section className="dropin">
                        <div>
                            <h2>The drop-in component</h2>
                            <p>
                                <code>{'<TranscriptPlayer>'}</code> is the hook and the terminal in one, with a pause button in the title bar. This one replays
                                the bundled sample in a loop, as on a landing page.
                            </p>
                            <pre>{`import { TranscriptPlayer, fromUrl } from '@conversationjs/react';
import '@conversationjs/react/styles.css';

const sample = fromUrl('/sample-session.jsonl');

<TranscriptPlayer source={sample} title="~/stepline — claude"
  rows={14} loop theme="light" />`}</pre>
                            <p>
                                <a href="#react">React code</a> writes this for your own session, with the options you pick, and runs it as you edit it.
                            </p>
                            <h2>Following a live session</h2>
                            <pre>{`// vite.config.ts — off unless you opt in: CONVERSATIONJS_SESSIONS=1 npx vite
import { conversationsVitePlugin } from '@conversationjs/server';
plugins: [react(), conversationsVitePlugin()]

// in the app
const live = useMemo(() =>
  fromEventSource(\`/__conversationjs/v1/sessions/\${id}/stream\`), [id]);
const { frame } = useTranscriptPlayer(live, { history: 1 });
return <Terminal frame={frame} />;`}</pre>
                        </div>
                        <TranscriptPlayer source={sample} title="~/stepline — claude" rows={14} loop theme="light" showRestart />
                    </section>
                </>
            )}
        </div>
    );
};
