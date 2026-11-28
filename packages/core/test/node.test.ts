import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { findSessions, projectFolderFor, serveTranscripts, sessionsOptedIn, tailFile, transcriptsVitePlugin } from '../src/node/index';

const root = mkdtempSync(join(tmpdir(), 'conversationjs-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const until = async (check: () => boolean, ms = 3000) => {
    const start = Date.now();
    while (!check()) {
        if (Date.now() - start > ms) throw new Error('timed out');
        await new Promise((done) => setTimeout(done, 20));
    }
};

describe('following a log on disk', () => {
    it('delivers what is there, then each append, whole lines only', async () => {
        const path = join(root, 'tail.jsonl');
        writeFileSync(path, '{"a":1}\n{"b":');
        const chunks: [string, boolean][] = [];
        let historyDone = false;
        const tail = tailFile(path, (text, { history }) => chunks.push([text, history]), { interval: 50, onHistoryEnd: () => (historyDone = true) });
        await until(() => historyDone);
        expect(chunks).toEqual([['{"a":1}\n', true]]);
        appendFileSync(path, '2}\n{"c":3}\n');
        await until(() => chunks.length === 2);
        expect(chunks[1]).toEqual(['{"b":2}\n{"c":3}\n', false]);
        expect(tail.offset).toBe(Buffer.byteLength('{"a":1}\n{"b":2}\n{"c":3}\n'));
        tail.stop();
    });
});

describe('the tail server', () => {
    const projects = join(root, 'projects');
    const project = projectFolderFor('/home/me/app');
    mkdirSync(join(projects, project), { recursive: true });
    const log = join(projects, project, 'abc.jsonl');
    writeFileSync(log, '{"type":"ai-title","aiTitle":"Hello"}\n{"type":"user","cwd":"/home/me/app","message":{"content":"hi"}}\n');

    it('finds session logs with their titles', async () => {
        expect(project).toBe('-home-me-app');
        const sessions = await findSessions({ projectsDir: projects });
        expect(sessions).toMatchObject([{ id: 'abc', project, title: 'Hello', cwd: '/home/me/app' }]);
    });

    it('lists sessions and streams one as Server-Sent Events, refusing other hosts and origins', async () => {
        const server = await serveTranscripts({ port: 0, projectsDir: projects });
        const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        try {
            expect(await (await fetch(`${base}/sessions`)).json()).toMatchObject([{ id: 'abc' }]);
            expect((await fetch(`${base}/sessions`, { headers: { Origin: 'https://evil.example' } })).status).toBe(403);
            expect((await fetch(`${base}/sessions/..%2f..%2fetc/passwd`)).status).toBe(400);

            const controller = new AbortController();
            const response = await fetch(`${base}/sessions/${project}/abc/stream`, { signal: controller.signal, headers: { Origin: 'http://localhost:5173' } });
            expect(response.headers.get('content-type')).toContain('text/event-stream');
            expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:5173');
            const reader = response.body!.getReader();
            let text = '';
            const read = async (marker: string) => {
                while (!text.includes(marker)) text += new TextDecoder().decode((await reader.read()).value);
            };
            await read('event: history-end');
            expect(text).toContain('event: history\ndata: "{\\"type\\":\\"ai-title\\"');
            appendFileSync(log, '{"type":"user","message":{"content":"more"}}\n');
            await read('event: append');
            expect(text).toMatch(/id: \d+\nevent: append\ndata: ".*more/);
            controller.abort();
        } finally {
            server.close();
        }
    });
});

describe('the Vite plugin', () => {
    /** A stand-in dev server that records what gets mounted. */
    const mounted = (plugin: ReturnType<typeof transcriptsVitePlugin>) => {
        const bases: string[] = [];
        plugin.configureServer({ middlewares: { use: (base) => bases.push(base) } });
        return bases;
    };
    const withEnv = <T>(value: string | undefined, run: () => T): T => {
        const before = process.env.CONVERSATIONJS_SESSIONS;
        if (value === undefined) delete process.env.CONVERSATIONJS_SESSIONS;
        else process.env.CONVERSATIONJS_SESSIONS = value;
        try {
            return run();
        } finally {
            if (before === undefined) delete process.env.CONVERSATIONJS_SESSIONS;
            else process.env.CONVERSATIONJS_SESSIONS = before;
        }
    };

    it('reads no sessions unless opted in', () => {
        expect(withEnv(undefined, () => mounted(transcriptsVitePlugin()))).toEqual([]);
        expect(withEnv('0', () => mounted(transcriptsVitePlugin()))).toEqual([]);
        expect(transcriptsVitePlugin().apply).toBe('serve');
    });

    it('is opted in by CONVERSATIONJS_SESSIONS=1, or in code', () => {
        expect(withEnv('1', () => mounted(transcriptsVitePlugin()))).toEqual(['/__transcripts']);
        expect(withEnv(undefined, () => mounted(transcriptsVitePlugin({ enabled: true, base: '/api' })))).toEqual(['/api']);
        expect(withEnv('1', () => mounted(transcriptsVitePlugin({ enabled: false })))).toEqual([]);
        expect(sessionsOptedIn({ CONVERSATIONJS_SESSIONS: 'true' })).toBe(true);
        expect(sessionsOptedIn({})).toBe(false);
    });
});
