import { createReadStream, watch, type FSWatcher } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { homedir } from 'node:os';
import { basename, join, resolve } from 'node:path';

/*
  The Node side: find Claude Code's session logs, follow one as it grows,
  and stream it to a browser as Server-Sent Events.

  Session logs hold everything a session saw — code, paths, secrets pasted
  into a prompt — so the server only answers requests addressed to
  localhost (a DNS-rebinding guard) and only grants CORS to localhost
  origins unless told otherwise. Keep it bound to 127.0.0.1.
*/

export const DEFAULT_PROJECTS_DIR = join(homedir(), '.claude', 'projects');

export interface SessionInfo {
    /** The session's id (the file name without `.jsonl`). */
    id: string;
    /** The project folder's name (Claude Code's mangled path, e.g. `-home-me-work-app`). */
    project: string;
    path: string;
    size: number;
    /** Last written, ms since the epoch. */
    mtime: number;
    /** The session's title, when the log has one. */
    title?: string;
    /** The working directory the session ran in. */
    cwd?: string;
}

const SAFE_NAME = /^[\w.-]+$/;

/** Reads up to `length` bytes of `path` from `position`. */
const readSlice = async (path: string, position: number, length: number): Promise<string> => {
    const handle = await open(path, 'r');
    try {
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, position);
        return buffer.subarray(0, bytesRead).toString('utf8');
    } finally {
        await handle.close();
    }
};

/** The title and working directory from a log's head and tail, without reading all of it. */
const describe = async (path: string, size: number): Promise<{ title?: string; cwd?: string }> => {
    const head = await readSlice(path, 0, Math.min(size, 64 * 1024));
    const tailStart = Math.max(0, size - 256 * 1024);
    const tail = tailStart > 0 ? await readSlice(path, tailStart, size - tailStart) : head;
    let title: string | undefined;
    let custom: string | undefined;
    let cwd: string | undefined;
    for (const line of [...head.split('\n'), ...tail.split('\n')]) {
        if (!line.includes('"title"') && !line.includes('Title"') && !line.includes('"cwd"')) continue;
        try {
            const record = JSON.parse(line) as Record<string, unknown>;
            if (typeof record.cwd === 'string') cwd ??= record.cwd;
            if (record.type === 'custom-title' && typeof record.customTitle === 'string') custom = record.customTitle;
            if (record.type === 'ai-title' && typeof record.aiTitle === 'string') title = record.aiTitle;
        } catch {
            // a line cut by the slice
        }
    }
    return { title: custom ?? title, cwd };
};

/** Claude Code's session logs, newest first. (Over HTTP, `path` is left out.) */
export const findSessions = async (options: { projectsDir?: string; limit?: number; project?: string } = {}): Promise<SessionInfo[]> => {
    const root = options.projectsDir ?? DEFAULT_PROJECTS_DIR;
    let projects: string[];
    try {
        projects = options.project ? [options.project] : await readdir(root);
    } catch {
        return [];
    }
    const found: SessionInfo[] = [];
    for (const project of projects) {
        let files: string[];
        try {
            files = (await readdir(join(root, project))).filter((file) => file.endsWith('.jsonl'));
        } catch {
            continue;
        }
        for (const file of files) {
            const path = join(root, project, file);
            const info = await stat(path).catch(() => undefined);
            if (info?.isFile()) found.push({ id: basename(file, '.jsonl'), project, path, size: info.size, mtime: info.mtimeMs });
        }
    }
    found.sort((a, b) => b.mtime - a.mtime);
    const sessions = found.slice(0, options.limit ?? 50);
    await Promise.all(sessions.map(async (session) => Object.assign(session, await describe(session.path, session.size).catch(() => ({})))));
    return sessions;
};

/** Claude Code's project folder name for a working directory (`/home/me/app` → `-home-me-app`). */
export const projectFolderFor = (cwd: string): string => resolve(cwd).replace(/[^a-zA-Z0-9]/g, '-');

export interface TailOptions {
    /** Start at this byte (a line boundary); default 0. */
    from?: number;
    /** How often to check for growth when file events are missed, in ms. */
    interval?: number;
}

export interface Tail {
    stop(): void;
    /** Bytes delivered so far — always at a line boundary. */
    readonly offset: number;
}

/**
 * **Follows a file as it grows**, delivering whole lines only: first what
 * is there (`history: true`), then each append. Watches the file and polls
 * as well, since file events are unreliable on some systems.
 */
export const tailFile = (
    path: string,
    onChunk: (text: string, info: { history: boolean; offset: number }) => void,
    options: TailOptions & { onHistoryEnd?: () => void; onError?: (error: unknown) => void } = {},
): Tail => {
    let offset = options.from ?? 0;
    let pending: Buffer = Buffer.alloc(0);
    let reading = false;
    let again = false;
    let stopped = false;
    let history = true;
    let watcher: FSWatcher | undefined;

    const deliver = (bytes: Buffer) => {
        const data = pending.length ? Buffer.concat([pending, bytes]) : bytes;
        const lastNewline = data.lastIndexOf(0x0a);
        if (lastNewline === -1) {
            pending = data;
            return;
        }
        const complete = data.subarray(0, lastNewline + 1);
        pending = Buffer.from(data.subarray(lastNewline + 1));
        offset += complete.length;
        onChunk(complete.toString('utf8'), { history, offset });
    };

    const read = async () => {
        if (stopped) return;
        if (reading) {
            again = true;
            return;
        }
        reading = true;
        try {
            const info = await stat(path);
            const readFrom = offset + pending.length;
            if (info.size < readFrom) {
                // Truncated or replaced: start over.
                offset = 0;
                pending = Buffer.alloc(0);
            }
            if (info.size > offset + pending.length) {
                await new Promise<void>((done, fail) => {
                    const stream = createReadStream(path, { start: offset + pending.length, end: info.size - 1 });
                    stream.on('data', (chunk) => !stopped && deliver(chunk as Buffer));
                    stream.on('end', done);
                    stream.on('error', fail);
                });
            }
        } catch (error) {
            options.onError?.(error);
        } finally {
            reading = false;
        }
        if (again) {
            again = false;
            await read();
        }
    };

    const timer = setInterval(() => void read(), options.interval ?? 1000);
    void read().then(() => {
        if (stopped) return;
        history = false;
        options.onHistoryEnd?.();
        try {
            watcher = watch(path, () => void read());
            watcher.on('error', () => watcher?.close());
        } catch {
            // polling alone will do
        }
    });

    return {
        stop() {
            stopped = true;
            clearInterval(timer);
            watcher?.close();
        },
        get offset() {
            return offset;
        },
    };
};

export interface MiddlewareOptions {
    projectsDir?: string;
    /** How many sessions `/sessions` lists. */
    limit?: number;
    /** Origins allowed to read across origins (CORS). Default: any localhost origin. */
    allowOrigin?: (origin: string) => boolean;
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\]|[\w-]+\.localhost)(:\d+)?$/i;
const isLocalOrigin = (origin: string): boolean => {
    try {
        return LOCAL_HOST.test(new URL(origin).host);
    } catch {
        return false;
    }
};

type Next = (error?: unknown) => void;
export type Middleware = (req: IncomingMessage, res: ServerResponse, next?: Next) => void;

const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
};

/** Streams a file as SSE: `history` chunks, `history-end`, then `append` chunks. Each message's id is its end byte. */
export const streamFile = (req: IncomingMessage, res: ServerResponse, path: string, from = 0): void => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
    });
    res.write('retry: 2000\n\n');
    const resumed = from > 0;
    if (resumed) res.write('event: history-end\ndata: {}\n\n');
    const send = (event: string, data: unknown, id?: number) =>
        res.write(`${id !== undefined ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const tail = tailFile(path, (text, { history, offset }) => send(history && !resumed ? 'history' : 'append', text, offset), {
        from,
        onHistoryEnd: () => !resumed && send('history-end', {}),
        onError: (error) => send('failure', error instanceof Error ? error.message : String(error)),
    });
    const heartbeat = setInterval(() => res.write(': keep-alive\n\n'), 15_000);
    req.on('close', () => {
        tail.stop();
        clearInterval(heartbeat);
    });
};

/**
 * **Connect-style middleware** (Vite, Express, plain `http`):
 *
 * - `GET /sessions` — the newest session logs (`SessionInfo[]`)
 * - `GET /sessions/:project/:id` — a log's text
 * - `GET /sessions/:project/:id/stream` — the log as SSE, followed live
 *
 * Mount it under a prefix (`app.use('/api', transcriptMiddleware())`).
 */
export const transcriptMiddleware = (options: MiddlewareOptions = {}): Middleware => {
    const root = options.projectsDir ?? DEFAULT_PROJECTS_DIR;
    const allowOrigin = options.allowOrigin ?? isLocalOrigin;
    return (req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost');
        const parts = url.pathname.split('/').filter(Boolean);
        if (parts[0] !== 'sessions' || req.method !== 'GET') {
            if (next) next();
            else json(res, 404, { error: 'Not found' });
            return;
        }
        if (!LOCAL_HOST.test(req.headers.host ?? '')) return json(res, 403, { error: 'Only localhost may read session logs' });
        const origin = req.headers.origin;
        if (origin) {
            if (!allowOrigin(origin)) return json(res, 403, { error: `Origin ${origin} is not allowed` });
            res.setHeader('Access-Control-Allow-Origin', origin);
            res.setHeader('Vary', 'Origin');
        }

        if (parts.length === 1) {
            const limit = Number(url.searchParams.get('limit')) || options.limit;
            findSessions({ projectsDir: root, limit, project: url.searchParams.get('project') ?? undefined })
                .then((sessions) =>
                    json(
                        res,
                        200,
                        sessions.map(({ path: _path, ...session }) => session),
                    ),
                )
                .catch((error: unknown) => json(res, 500, { error: String(error) }));
            return;
        }
        const [, project, id, action] = parts;
        if (!project || !id || !SAFE_NAME.test(project) || !SAFE_NAME.test(id) || parts.length > 4) return json(res, 400, { error: 'Bad session path' });
        const path = join(root, project, id.endsWith('.jsonl') ? id : `${id}.jsonl`);
        stat(path)
            .then((info) => {
                if (!info.isFile()) return json(res, 404, { error: 'No such session' });
                if (action === 'stream') {
                    const lastId = Number(req.headers['last-event-id'] ?? url.searchParams.get('from') ?? 0);
                    streamFile(req, res, path, Number.isFinite(lastId) && lastId > 0 ? lastId : 0);
                } else if (action === undefined) {
                    res.writeHead(200, { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store' });
                    createReadStream(path).pipe(res);
                } else json(res, 404, { error: 'Not found' });
            })
            .catch(() => json(res, 404, { error: 'No such session' }));
    };
};

/** The environment variable that opts in to reading session logs from a Vite dev server. */
export const SESSIONS_ENV = 'CONVERSATIONJS_SESSIONS';

/** Whether the environment opts in: `CONVERSATIONJS_SESSIONS=1` (or `true`, `yes`). */
export const sessionsOptedIn = (env: Record<string, string | undefined> = process.env): boolean => /^(1|true|yes)$/i.test(env[SESSIONS_ENV] ?? '');

export interface VitePluginOptions extends MiddlewareOptions {
    /** Where to mount the endpoints (default `/__transcripts`). */
    base?: string;
    /**
     * Read session logs at all. **Off unless opted in**: by default it is on
     * only when the dev server was started with `CONVERSATIONJS_SESSIONS=1`,
     * so a config that includes this plugin exposes nobody's sessions by
     * merely running `vite`. Pass `true`/`false` to decide in code (from your
     * own flag or `--mode`).
     */
    enabled?: boolean;
}

/**
 * **A Vite plugin that serves your Claude Code sessions to the dev server's
 * pages** (`transcriptMiddleware` under `/__transcripts`). It does nothing
 * unless opted in (`enabled`, or `CONVERSATIONJS_SESSIONS=1`), only on
 * `vite dev` (never in a build), and only to requests addressed to
 * localhost.
 */
export const transcriptsVitePlugin = (options: VitePluginOptions = {}) => ({
    name: 'conversationjs-transcripts',
    apply: 'serve' as const,
    configureServer(server: { middlewares: { use: (base: string, handler: Middleware) => void }; config?: { logger?: { info: (message: string) => void } } }) {
        if (!(options.enabled ?? sessionsOptedIn())) return;
        const base = options.base ?? '/__transcripts';
        server.middlewares.use(base, transcriptMiddleware(options));
        server.config?.logger?.info(
            `\n  conversationjs: serving the Claude Code sessions in ${options.projectsDir ?? DEFAULT_PROJECTS_DIR} at ${base} (you opted in; localhost only)\n`,
        );
    },
});

/** A standalone server for the middleware, on 127.0.0.1. */
export const serveTranscripts = (options: MiddlewareOptions & { port?: number; host?: string } = {}): Promise<Server> => {
    const handler = transcriptMiddleware(options);
    const server = createServer((req, res) => handler(req, res));
    return new Promise((done, fail) => {
        server.once('error', fail);
        server.listen(options.port ?? 4777, options.host ?? '127.0.0.1', () => done(server));
    });
};
