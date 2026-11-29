import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { Duplex } from 'node:stream';
import { checkAccess, type AccessOptions } from './access';
import { Catalog, type CatalogOptions } from './catalog';
import { ClaudeHome, DEFAULT_PROJECTS_DIR, projectFolderFor } from './claude-home';
import { handleHttp } from './http';
import type { WaterMarks } from './flow';
import { Hub, type HubOptions } from './hub';
import { createWebSockets } from './websocket';

/*
  The conversation server: ClaudeHome → Catalog → Hub, served over HTTP,
  SSE and a WebSocket under one base path (docs/design/live-streaming.md).

    <base>/v1/sessions             the catalog          (HTTP)
    <base>/v1/sessions/:id/log     a log's bytes        (HTTP, Range)
    <base>/v1/sessions/:id/stream  one session          (SSE)
    <base>/v1/ws                   catalog + sessions   (WebSocket, multiplexed)

  Embed it (`handleRequest` and `handleUpgrade` on your own server, or the
  Vite plugin), or run it alone (`serve`, `conversationjs serve`). It reads
  nothing until it is created: that is the consent.
*/

export interface ConversationServerOptions extends CatalogOptions, HubOptions, AccessOptions, WaterMarks {
    projectsDir?: string;
    /** Only these working directories' sessions (default: every project). */
    projects?: readonly string[];
    /** The path everything is served under (default `''`). */
    base?: string;
}

export interface ConversationServer {
    readonly catalog: Catalog;
    readonly hub: Hub;
    /** Resolves when the catalog has scanned and read the newest sessions. */
    readonly ready: Promise<void>;
    /** Connect-style handler: calls `next` (or answers 404) for paths that aren't ours. */
    handleRequest(req: IncomingMessage, res: ServerResponse, next?: (error?: unknown) => void): void;
    /** For an HTTP server's `upgrade` event: true if it was ours (handled or refused), false to leave it to others. */
    handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer): boolean;
    /** Drops every connection; from then on, its paths are answered 503 and its upgrades refused. */
    close(): void;
}

const trimBase = (base: string) => (base === '/' ? '' : base.replace(/\/+$/, ''));

export const createConversationServer = (options: ConversationServerOptions = {}): ConversationServer => {
    const base = trimBase(options.base ?? '');
    const home = new ClaudeHome(options.projectsDir ?? DEFAULT_PROJECTS_DIR, options.projects?.map(projectFolderFor));
    const catalog = new Catalog(home, options);
    const hub = new Hub(catalog, options);
    const sockets = createWebSockets({ catalog, hub }, options);
    const ready = catalog.start();
    ready.catch(() => {});
    let closed = false;
    const GONE = '{"error":"The conversation server has closed"}';

    const ownPath = (url: string | undefined): { path: string; query: URLSearchParams } | undefined => {
        const parsed = new URL(url ?? '/', 'http://localhost');
        if (base && parsed.pathname !== base && !parsed.pathname.startsWith(`${base}/`)) return undefined;
        const path = parsed.pathname.slice(base.length) || '/';
        return path.startsWith('/v1/') || path === '/v1' ? { path, query: parsed.searchParams } : undefined;
    };

    return {
        catalog,
        hub,
        ready,
        handleRequest(req, res, next) {
            const own = ownPath(req.url);
            if (!own || own.path === '/v1/ws') {
                if (next) next();
                else {
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end('{"error":"Not found"}');
                }
                return;
            }
            if (closed) {
                res.writeHead(503, { 'Content-Type': 'application/json' });
                res.end(GONE);
                return;
            }
            const access = checkAccess(req, options);
            if (!access.ok) {
                res.writeHead(access.status, { 'Content-Type': 'application/json' });
                res.end(JSON.stringify({ error: access.message }));
                return;
            }
            if (access.origin) {
                res.setHeader('Access-Control-Allow-Origin', access.origin);
                res.setHeader('Vary', 'Origin');
            }
            void ready.then(() => {
                if (closed) {
                    res.writeHead(503, { 'Content-Type': 'application/json' });
                    res.end(GONE);
                    return;
                }
                if (!handleHttp(req, res, own.path, own.query, { catalog, hub, marks: options })) {
                    res.writeHead(404, { 'Content-Type': 'application/json' });
                    res.end('{"error":"Not found"}');
                }
            });
        },
        handleUpgrade(req, socket, head) {
            const own = ownPath(req.url);
            if (own?.path !== '/v1/ws') return false;
            // ws accepts upgrades even after its server closed: refuse them here, or they'd connect to nothing.
            const refuse = () => socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
            if (closed) {
                refuse();
                return true;
            }
            const access = checkAccess(req, options);
            if (!access.ok) {
                socket.end(`HTTP/1.1 ${access.status} Forbidden\r\nConnection: close\r\n\r\n`);
                return true;
            }
            void ready.then(() => (closed ? refuse() : sockets.handleUpgrade(req, socket, head)));
            return true;
        },
        close() {
            closed = true;
            sockets.close();
            hub.close();
            catalog.stop();
        },
    };
};

/** Runs the server on its own, on 127.0.0.1 by default. */
export const serve = async (
    options: ConversationServerOptions & { port?: number; host?: string } = {},
): Promise<{ server: Server; conversations: ConversationServer; url: string; close(): Promise<void> }> => {
    const conversations = createConversationServer(options);
    const server = createServer((req, res) => conversations.handleRequest(req, res));
    server.on('upgrade', (req, socket, head) => {
        if (!conversations.handleUpgrade(req, socket, head)) socket.destroy();
    });
    try {
        await new Promise<void>((done, fail) => {
            server.once('error', fail);
            server.listen(options.port ?? 4777, options.host ?? '127.0.0.1', () => done());
        });
    } catch (error) {
        // Not listening (the port is taken, say): stop the catalog it had already started.
        conversations.close();
        throw error;
    }
    await conversations.ready;
    const address = server.address();
    const port = typeof address === 'object' && address ? address.port : options.port;
    return {
        server,
        conversations,
        url: `http://${options.host ?? '127.0.0.1'}:${port}${trimBase(options.base ?? '')}`,
        close: () =>
            new Promise<void>((done) => {
                conversations.close();
                server.closeAllConnections?.();
                server.close(() => done());
            }),
    };
};

/** The environment variable that opts a Vite dev server in to reading session logs. */
export const SESSIONS_ENV = 'CONVERSATIONJS_SESSIONS';

/** Whether the environment opts in: `CONVERSATIONJS_SESSIONS=1` (or `true`, `yes`). */
export const sessionsOptedIn = (env: Record<string, string | undefined> = process.env): boolean => /^(1|true|yes)$/i.test(env[SESSIONS_ENV] ?? '');

export interface VitePluginOptions extends ConversationServerOptions {
    /** Off unless opted in: by default on only when started with `CONVERSATIONJS_SESSIONS=1`. */
    enabled?: boolean;
}

interface ViteDevServer {
    middlewares: { use: (handler: (req: IncomingMessage, res: ServerResponse, next: (error?: unknown) => void) => void) => void };
    httpServer?: {
        on(event: 'upgrade', listener: (req: IncomingMessage, socket: Duplex, head: Buffer) => void): void;
        on(event: 'close', listener: () => void): void;
    } | null;
    config?: { logger?: { info: (message: string) => void } };
}

/**
 * **A Vite plugin that serves your Claude Code sessions to the dev server's
 * pages**, under `/__conversationjs` by default. Reads nothing unless opted
 * in (`enabled`, or `CONVERSATIONJS_SESSIONS=1`), only on `vite dev`, and
 * only to this machine.
 */
export const conversationsVitePlugin = (options: VitePluginOptions = {}) => ({
    name: 'conversationjs-server',
    apply: 'serve' as const,
    configureServer(server: ViteDevServer) {
        if (!(options.enabled ?? sessionsOptedIn())) return;
        const base = options.base ?? '/__conversationjs';
        const conversations = createConversationServer({ ...options, base });
        server.middlewares.use((req, res, next) => conversations.handleRequest(req, res, next));
        // Vite's own HMR socket shares the server: only our path is handled here.
        server.httpServer?.on('upgrade', (req, socket, head) => void conversations.handleUpgrade(req, socket, head));
        server.httpServer?.on('close', () => conversations.close());
        server.config?.logger?.info(
            `\n  conversationjs: serving the Claude Code sessions in ${options.projectsDir ?? DEFAULT_PROJECTS_DIR} at ${base}/v1 (you opted in; this machine only)\n`,
        );
    },
});
