import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocketServer, type WebSocket } from 'ws';
import { parseMessage, PROTOCOL_VERSION, type ClientMessage, type From, type ServerMessage } from '@conversationjs/core';
import type { Catalog, CatalogChange } from './catalog';
import { flowFor, type WaterMarks } from './flow';
import type { Hub } from './hub';

/*
  The multiplexed WebSocket (`/v1/ws`): one connection carries the catalog
  and any number of session subscriptions, changed without reconnecting —
  what the viewer uses (no 6-connections-per-origin ceiling, as one SSE
  stream per session would have).
*/

export interface WebSocketContext {
    catalog: Catalog;
    hub: Hub;
}

const isFrom = (value: unknown): value is From => {
    if (value === 'start' || value === 'end') return true;
    if (!value || typeof value !== 'object') return false;
    const from = value as { offset?: unknown; generation?: unknown; turns?: unknown };
    if (typeof from.turns === 'number') return Number.isInteger(from.turns);
    return typeof from.offset === 'number' && typeof from.generation === 'string';
};

export const createWebSockets = (ctx: WebSocketContext, marks: WaterMarks = {}) => {
    // permessage-deflate: log lines are JSON and compress several times over; small messages go as they are.
    const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024, perMessageDeflate: { threshold: 1024 } });

    wss.on('connection', (socket: WebSocket) => {
        const subscriptions = new Map<string, Promise<() => void>>();
        let unwatchCatalog: (() => void) | undefined;
        const send = (message: ServerMessage) => {
            if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
        };
        const flow = flowFor(
            () => socket.bufferedAmount,
            () => socket.readyState === socket.OPEN,
            marks,
        );
        send({ type: 'hello', protocol: PROTOCOL_VERSION, server: '@conversationjs/server', capabilities: ['catalog', 'multiplex'] });

        const unsubscribe = (session: string) => {
            const pending = subscriptions.get(session);
            subscriptions.delete(session);
            void pending?.then((stop) => stop());
        };

        socket.on('message', (data) => {
            const message = parseMessage<ClientMessage>(data.toString());
            if (!message) return send({ type: 'error', code: 'bad-request', message: 'Not a protocol message' });
            switch (message.type) {
                case 'watch-catalog': {
                    unwatchCatalog?.();
                    const forward = (change: CatalogChange) =>
                        send(
                            change.type === 'removed'
                                ? { type: 'session-removed', id: change.id }
                                : { type: change.type === 'added' ? 'session-added' : 'session-changed', session: change.session },
                        );
                    unwatchCatalog = ctx.catalog.subscribe(forward);
                    void ctx.catalog.snapshot(Math.min(Math.max(message.limit ?? 100, 1), 5000)).then((sessions) => send({ type: 'catalog', sessions }));
                    return;
                }
                case 'unwatch-catalog':
                    unwatchCatalog?.();
                    unwatchCatalog = undefined;
                    return;
                case 'subscribe': {
                    if (typeof message.session !== 'string' || (message.from !== undefined && !isFrom(message.from))) {
                        return send({ type: 'error', code: 'bad-request', message: 'subscribe needs a session and a valid from' });
                    }
                    unsubscribe(message.session);
                    subscriptions.set(
                        message.session,
                        ctx.hub.subscribe(message.session, message.from ?? 'start', send, flow, { subagents: message.subagents === true }),
                    );
                    return;
                }
                case 'unsubscribe':
                    unsubscribe(message.session);
                    return;
                default:
                    send({ type: 'error', code: 'bad-request', message: `Unknown message ${(message as { type: string }).type}` });
            }
        });

        socket.on('close', () => {
            unwatchCatalog?.();
            for (const session of [...subscriptions.keys()]) unsubscribe(session);
        });
    });

    return {
        handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer) {
            wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
        },
        close() {
            for (const client of wss.clients) client.terminate();
            wss.close();
        },
    };
};
