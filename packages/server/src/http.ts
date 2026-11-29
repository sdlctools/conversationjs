import { createReadStream } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { formatResumeToken, parseFrom, parseResumeToken, PROTOCOL_VERSION, type From, type ServerMessage } from '@conversationjs/core';
import type { Catalog } from './catalog';
import { constants, createGzip } from 'node:zlib';
import { flowFor, type WaterMarks } from './flow';
import type { Hub } from './hub';

/*
  The HTTP routes (paths relative to the server's base):

    GET /v1/sessions?limit=100      the catalog's newest sessions
    GET /v1/sessions/:id/log        a log's bytes (Range supported)
    GET /v1/sessions/:id/stream     a session as Server-Sent Events: protocol v1 messages, the event named by
                                    the message's type; `from=start|end|turns:-N`, `subagents=1`, and a reconnect resumes from
                                    Last-Event-ID (the resume token of the last lines received)
*/

const SESSION_ID = /^[\w.-]+$/;

const json = (res: ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(body));
};

export interface HttpContext {
    catalog: Catalog;
    hub: Hub;
    marks?: WaterMarks;
}

/** Handles a request under the base path (`path` without it); false if it isn't one of ours. */
export const handleHttp = (req: IncomingMessage, res: ServerResponse, path: string, query: URLSearchParams, ctx: HttpContext): boolean => {
    const parts = path.split('/').filter(Boolean);
    if (parts[0] !== 'v1' || parts[1] !== 'sessions') return false;
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        json(res, 405, { error: 'Only GET' });
        return true;
    }
    if (parts.length === 2) {
        const limit = Math.min(Math.max(Number(query.get('limit')) || 100, 1), 5000);
        ctx.catalog
            .snapshot(limit)
            .then((sessions) => json(res, 200, { protocol: PROTOCOL_VERSION, sessions }))
            .catch((error: unknown) => json(res, 500, { error: String(error) }));
        return true;
    }
    const id = parts[2]!;
    if (!SESSION_ID.test(id) || parts.length !== 4) {
        json(res, 400, { error: 'Bad session path' });
        return true;
    }
    if (parts[3] === 'log') {
        void sendLog(req, res, id, ctx);
        return true;
    }
    if (parts[3] === 'stream') {
        const token = parseResumeToken(req.headers['last-event-id'] as string | undefined);
        const from: From = token ?? parseFrom(query.get('from')) ?? 'start';
        streamSession(req, res, id, from, ctx, /^(1|true)$/.test(query.get('subagents') ?? ''));
        return true;
    }
    json(res, 404, { error: 'Not found' });
    return true;
};

const sendLog = async (req: IncomingMessage, res: ServerResponse, id: string, ctx: HttpContext) => {
    const file = await ctx.catalog.file(id);
    if (!file) return json(res, 404, { error: 'No such session' });
    const range = /^bytes=(\d+)-(\d*)$/.exec(String(req.headers.range ?? ''));
    const headers = { 'Content-Type': 'application/x-ndjson; charset=utf-8', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
    if (range) {
        const start = Number(range[1]);
        const end = range[2] ? Math.min(Number(range[2]), file.size - 1) : file.size - 1;
        if (start >= file.size || start > end) {
            res.writeHead(416, { 'Content-Range': `bytes */${file.size}` });
            return res.end();
        }
        res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${file.size}`, 'Content-Length': end - start + 1 });
        if (req.method === 'HEAD') return res.end();
        return void createReadStream(file.path, { start, end }).pipe(res);
    }
    res.writeHead(200, { ...headers, 'Content-Length': file.size });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file.path, { start: 0, end: Math.max(0, file.size - 1) }).pipe(res);
};

const streamSession = (req: IncomingMessage, res: ServerResponse, id: string, from: From, ctx: HttpContext, subagents = false) => {
    // gzip when the browser takes it (they all do), flushed after every event so nothing waits in the compressor.
    const gzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? '')) ? createGzip({ flush: constants.Z_SYNC_FLUSH }) : undefined;
    res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-store, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
        ...(gzip ? { 'Content-Encoding': 'gzip' } : {}),
    });
    gzip?.pipe(res);
    const out = gzip ?? res;
    // The stream may already be over (the viewer left, or it lagged) while the Hub still delivers: drop the write.
    const write = (text: string) => {
        if (out.writableEnded || out.destroyed || res.destroyed) return;
        out.write(text);
        gzip?.flush(constants.Z_SYNC_FLUSH);
    };
    write('retry: 2000\n\n');
    const send = (message: ServerMessage) => {
        const eventId = message.type === 'lines' || message.type === 'history-end' ? `id: ${formatResumeToken(message)}\n` : '';
        write(`${eventId}event: ${message.type}\ndata: ${JSON.stringify(message)}\n\n`);
        // Fell behind: end the response; EventSource reconnects with the last id it got and resumes from there.
        if (message.type === 'lagged') {
            if (gzip) gzip.end();
            else res.end();
        }
    };
    let gone = false;
    const flow = flowFor(
        () => res.writableLength + (gzip?.writableLength ?? 0),
        () => !gone,
        ctx.marks,
    );
    send({ type: 'hello', protocol: PROTOCOL_VERSION, server: '@conversationjs/server', capabilities: ['sse'] });
    let stop: (() => void) | undefined;
    void ctx.hub.subscribe(id, from, send, flow, { subagents: subagents }).then((release) => {
        if (gone) release();
        else stop = release;
    });
    const heartbeat = setInterval(() => write(': keep-alive\n\n'), 15_000);
    req.on('close', () => {
        gone = true;
        clearInterval(heartbeat);
        stop?.();
        gzip?.end();
    });
};
