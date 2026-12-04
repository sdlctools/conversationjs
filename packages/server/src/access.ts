import type { IncomingMessage } from 'node:http';

/*
  Who may read session logs. Logs hold everything a session saw — code,
  paths, anything pasted, sometimes secrets — so, for now (until the token
  access of phase 3):

  - only requests addressed to this machine (the Host header: a guard
    against DNS rebinding, where a hostile page resolves its own name to
    127.0.0.1);
  - only pages from this machine (the Origin header, which browsers send on
    cross-origin requests and on every WebSocket handshake: a guard against
    another site's page connecting to the local server).
*/

const LOCAL_HOST = /^(localhost|127\.\d+\.\d+\.\d+|\[::1\]|[\w-]+\.localhost)(:\d+)?$/i;

export const isLocalHost = (host: string | undefined): boolean => LOCAL_HOST.test(host ?? '');

export const isLocalOrigin = (origin: string): boolean => {
    try {
        return LOCAL_HOST.test(new URL(origin).host);
    } catch {
        return false;
    }
};

export interface AccessOptions {
    /** Origins allowed besides this machine's own pages (default: none). */
    allowOrigin?: (origin: string) => boolean;
}

export type AccessDecision = { ok: true; origin?: string } | { ok: false; status: number; message: string };

export const checkAccess = (req: IncomingMessage, options: AccessOptions = {}): AccessDecision => {
    if (!isLocalHost(req.headers.host)) return { ok: false, status: 403, message: 'Only requests to this machine may read session logs' };
    const origin = req.headers.origin;
    if (origin && !isLocalOrigin(origin) && !options.allowOrigin?.(origin)) return { ok: false, status: 403, message: `Origin ${origin} is not allowed` };
    return { ok: true, origin };
};
