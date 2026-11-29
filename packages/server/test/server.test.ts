import { appendFileSync, mkdirSync, mkdtempSync, rmSync, statSync, truncateSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import WebSocketImpl from 'ws';
import { TranscriptClient, type CatalogEntry, type ServerMessage, type TranscriptSink } from '@conversationjs/core';
import { Catalog } from '../src/catalog';
import { ClaudeHome } from '../src/claude-home';
import { Hub } from '../src/hub';
import { readLogInfo, stateOf } from '../src/log-info';
import { TurnIndex } from '../src/turn-index';
import { conversationsVitePlugin, createConversationServer, serve } from '../src/server';

// A fake ~/.claude/projects, written the way Claude Code writes it.
const root = mkdtempSync(join(tmpdir(), 'conversationjs-server-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
let dirCount = 0;
const projectsDir = () => {
    const dir = join(root, `projects-${++dirCount}`);
    mkdirSync(join(dir, '-work-app'), { recursive: true });
    return dir;
};

let n = 0;
const at = (msAgo = 0) => new Date(Date.now() - msAgo).toISOString();
const line = (record: object) => JSON.stringify({ uuid: `u${++n}`, sessionId: 's', cwd: '/work/app', ...record }) + '\n';
const prompt = (text: string, entrypoint = 'cli') => line({ type: 'user', entrypoint, timestamp: at(), message: { role: 'user', content: text } });
const reply = (text: string, stop = 'end_turn', entrypoint = 'cli') =>
    line({
        type: 'assistant',
        entrypoint,
        timestamp: at(),
        message: {
            id: `m${++n}`,
            role: 'assistant',
            model: 'claude-opus-5-5',
            content: [{ type: 'text', text }],
            stop_reason: stop,
            usage: { input_tokens: 3, output_tokens: 5 },
        },
    });
const turnEnd = () => line({ type: 'system', subtype: 'turn_duration', durationMs: 1000, timestamp: at() });
const title = (text: string) => JSON.stringify({ type: 'ai-title', aiTitle: text, sessionId: 's' }) + '\n';

const writeLog = (dir: string, id: string, text: string, ageMs = 0) => {
    const path = join(dir, '-work-app', `${id}.jsonl`);
    writeFileSync(path, text);
    if (ageMs) utimesSync(path, (Date.now() - ageMs) / 1000, (Date.now() - ageMs) / 1000);
    return path;
};

/** A log's head-and-tail reading, at its real size. */
const info = (path: string) => readLogInfo(path, statSync(path).size);

const until = async (check: () => boolean | Promise<boolean>, ms = 4000) => {
    const start = Date.now();
    while (!(await check())) {
        if (Date.now() - start > ms) throw new Error('timed out');
        await new Promise((done) => setTimeout(done, 20));
    }
};

const FAST = { rescanMs: 100, settleMs: 20, ageMs: 50, pollMs: 50, graceMs: 50 };
const closers: (() => unknown)[] = [];
afterEach(async () => {
    for (const close of closers.splice(0)) await close();
});

describe('what a log says about its session', () => {
    it('is working while a turn is open, waiting when it ended, idle when quiet past the limits', async () => {
        const dir = projectsDir();
        const now = Date.now();
        const open = await info(writeLog(dir, 'open', title('Fix it') + prompt('fix it') + reply('on it', 'tool_use')));
        expect(open).toMatchObject({ title: 'Fix it', cwd: '/work/app', kind: 'interactive', turnOpen: true });
        expect(stateOf(open, now - 60_000, now)).toBe('working');
        expect(stateOf(open, now - 31 * 60_000, now)).toBe('idle');

        const ended = await info(writeLog(dir, 'ended', prompt('hi') + reply('hello') + turnEnd()));
        expect(ended.turnOpen).toBe(false);
        expect(stateOf(ended, now - 60_000, now)).toBe('waiting');
        expect(stateOf(ended, now - 3 * 60 * 60_000, now)).toBe('idle');
    });

    it('calls a headless run that finished idle (it ends without turn_duration)', async () => {
        const dir = projectsDir();
        const run = await info(
            writeLog(
                dir,
                'run',
                prompt('go', 'sdk-cli') + reply('done', 'end_turn', 'sdk-cli') + JSON.stringify({ type: 'cost-state', totalCostUSD: 1 }) + '\n',
            ),
        );
        expect(run).toMatchObject({ kind: 'headless', turnOpen: false });
        expect(stateOf(run, Date.now(), Date.now())).toBe('idle');
    });
});

describe('the catalog', () => {
    it('lists sessions newest first with their state, and pushes changes as logs are written, added and removed', async () => {
        const dir = projectsDir();
        writeLog(dir, 'old', title('Old one') + prompt('a') + reply('b') + turnEnd(), 5 * 60 * 60_000);
        const live = writeLog(dir, 'live', title('Live one') + prompt('build it') + reply('reading', 'tool_use'));
        const catalog = new Catalog(new ClaudeHome(dir), FAST);
        closers.push(() => catalog.stop());
        await catalog.start();
        expect((await catalog.snapshot()).map((s) => [s.id, s.state, s.title])).toEqual([
            ['live', 'working', 'Live one'],
            ['old', 'idle', 'Old one'],
        ]);

        const changes: string[] = [];
        catalog.subscribe((change) =>
            changes.push(change.type === 'removed' ? `removed ${change.id}` : `${change.type} ${change.session.id} ${change.session.state}`),
        );
        appendFileSync(live, reply('done') + turnEnd());
        await until(() => changes.includes('changed live waiting'));
        writeLog(dir, 'new', prompt('hello'));
        await until(() => changes.includes('added new working'));
        unlinkSync(join(dir, '-work-app', 'old.jsonl'));
        await until(() => changes.includes('removed old'));
    });

    it('lets a state age with time alone: working turns idle past the stall limit', async () => {
        const dir = projectsDir();
        writeLog(dir, 'stuck', prompt('go') + reply('thinking', 'tool_use'));
        let now = Date.now();
        const catalog = new Catalog(new ClaudeHome(dir), { ...FAST, stallMs: 60_000, now: () => now });
        closers.push(() => catalog.stop());
        await catalog.start();
        expect((await catalog.snapshot())[0]!.state).toBe('working');
        const states: string[] = [];
        catalog.subscribe((change) => change.type === 'changed' && states.push(change.session.state));
        now += 2 * 60_000;
        await until(() => states.includes('idle'));
    });
});

describe('the hub', () => {
    const setup = async () => {
        const dir = projectsDir();
        const path = writeLog(dir, 's1', prompt('one') + reply('two'));
        const catalog = new Catalog(new ClaudeHome(dir), FAST);
        await catalog.start();
        const hub = new Hub(catalog, FAST);
        closers.push(
            () => hub.close(),
            () => catalog.stop(),
        );
        const collect = () => {
            const messages: ServerMessage[] = [];
            return {
                messages,
                send: (message: ServerMessage) => messages.push(message),
                text: () => messages.flatMap((m) => (m.type === 'lines' ? [m.text] : [])).join(''),
            };
        };
        return { path, hub, collect };
    };

    it('sends the history, then live lines; any number of readers share one tail', async () => {
        const { path, hub, collect } = await setup();
        const a = collect();
        const b = collect();
        await hub.subscribe('s1', 'start', a.send);
        await hub.subscribe('s1', 'start', b.send);
        expect(hub.openTails).toBe(1);
        expect(a.messages.map((m) => m.type)).toEqual(['history-start', 'lines', 'history-end']);
        const more = reply('three');
        appendFileSync(path, more);
        await until(() => a.text().endsWith(more) && b.text().endsWith(more));
        expect(a.text()).toBe(b.text());
        expect((a.messages.at(-1) as { history: boolean }).history).toBe(false);
    });

    it('holds a half-written line until it is whole', async () => {
        const { path, hub, collect } = await setup();
        const a = collect();
        await hub.subscribe('s1', 'end', a.send);
        const next = reply('four');
        appendFileSync(path, next.slice(0, 20));
        await new Promise((done) => setTimeout(done, 200));
        expect(a.messages.filter((m) => m.type === 'lines')).toHaveLength(0);
        appendFileSync(path, next.slice(20));
        await until(() => a.text() === next);
    });

    it('resumes from a token with only what was missed, and starts over when the file is replaced', async () => {
        const { path, hub, collect } = await setup();
        const first = collect();
        const stop = await hub.subscribe('s1', 'start', first.send);
        const end = first.messages.find((m) => m.type === 'history-end') as Extract<ServerMessage, { type: 'history-end' }>;
        stop();
        const missed = reply('while away');
        appendFileSync(path, missed);
        const back = collect();
        await hub.subscribe('s1', { offset: end.offset, generation: end.generation }, back.send);
        expect(back.text()).toBe(missed);

        const resets = collect();
        await hub.subscribe('s1', 'end', resets.send);
        truncateSync(path, 0);
        appendFileSync(path, prompt('fresh'));
        await until(() => resets.messages.some((m) => m.type === 'reset'));
    });

    it('stops a tail a little after its last reader leaves', async () => {
        const { hub, collect } = await setup();
        const stop = await hub.subscribe('s1', 'end', collect().send);
        expect(hub.openTails).toBe(1);
        stop();
        await until(() => hub.openTails === 0);
    });
});

describe('a slow reader', () => {
    it('gets its history no faster than it takes it, and is told when it falls behind live', async () => {
        const dir = projectsDir();
        const path = writeLog(dir, 's1', Array.from({ length: 40 }, (_, i) => reply(`line ${i} `.padEnd(200, '.'))).join(''));
        const catalog = new Catalog(new ClaudeHome(dir), FAST);
        await catalog.start();
        const hub = new Hub(catalog, { ...FAST, chunkBytes: 1024 });
        closers.push(
            () => hub.close(),
            () => catalog.stop(),
        );

        let waits = 0;
        let full = false;
        const messages: ServerMessage[] = [];
        await hub.subscribe('s1', 'start', (m) => messages.push(m), { wait: async () => void (waits += 1), full: () => full });
        const chunks = messages.filter((m) => m.type === 'lines').length;
        expect(chunks).toBeGreaterThan(5);
        expect(waits).toBe(chunks);

        const end = messages.find((m) => m.type === 'history-end') as Extract<ServerMessage, { type: 'history-end' }>;
        full = true;
        appendFileSync(path, reply('one too many'));
        await until(() => messages.some((m) => m.type === 'lagged'));
        expect(messages.at(-1)).toEqual({ type: 'lagged', session: 's1', offset: end.offset, generation: end.generation });
        await until(() => hub.openTails === 0);
    });
});

describe('sub-agents', () => {
    it('streams a session’s sub-agents’ logs tagged with their calls, history then live, and ones that start later', async () => {
        const dir = projectsDir();
        writeLog(dir, 's1', prompt('survey it') + reply('starting an agent', 'tool_use'));
        const agents = join(dir, '-work-app', 's1', 'subagents');
        mkdirSync(agents, { recursive: true });
        const agentLine = (text: string, agentId: string) =>
            line({
                type: 'assistant',
                isSidechain: true,
                agentId,
                timestamp: at(),
                message: { id: `m${++n}`, role: 'assistant', model: 'claude-haiku-5-5', content: [{ type: 'text', text }] },
            });
        writeFileSync(join(agents, 'agent-a1.meta.json'), JSON.stringify({ toolUseId: 'toolu_1', description: 'Survey' }));
        writeFileSync(join(agents, 'agent-a1.jsonl'), agentLine('reading', 'a1'));
        const catalog = new Catalog(new ClaudeHome(dir), FAST);
        await catalog.start();
        const hub = new Hub(catalog, { ...FAST, agentPollMs: 50 });
        closers.push(
            () => hub.close(),
            () => catalog.stop(),
        );

        const messages: ServerMessage[] = [];
        await hub.subscribe('s1', 'start', (m) => messages.push(m), undefined, { subagents: true });
        const agentLines = () =>
            messages.flatMap((m) =>
                m.type === 'lines' && m.agent
                    ? [`${m.agent.id}/${m.agent.toolUseId}/${m.history}: ${JSON.parse(m.text.trim().split('\n').at(-1)!).message.content[0].text}`]
                    : [],
            );
        await until(() => agentLines().length === 1);
        expect(agentLines()).toEqual(['a1/toolu_1/true: reading']);

        appendFileSync(join(agents, 'agent-a1.jsonl'), agentLine('found it', 'a1'));
        await until(() => agentLines().length === 2);
        writeFileSync(join(agents, 'agent-a2.meta.json'), JSON.stringify({ toolUseId: 'toolu_2' }));
        writeFileSync(join(agents, 'agent-a2.jsonl'), agentLine('second agent', 'a2'));
        await until(() => agentLines().length === 3);
        expect(agentLines()).toEqual(['a1/toolu_1/true: reading', 'a1/toolu_1/false: found it', 'a2/toolu_2/true: second agent']);
        // The session's own lines carry no agent, and its resume token isn't moved by the agents'.
        expect(messages.filter((m) => m.type === 'lines' && !m.agent)).toHaveLength(1);
    });
});

describe('the turn index', () => {
    it('finds where each prompt of the main conversation starts, by the parser’s rules', () => {
        const lines = [
            prompt('first'),
            reply('ok', 'tool_use'),
            line({ type: 'user', timestamp: at(), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't', content: 'x' }] } }),
            line({ type: 'user', timestamp: at(), message: { role: 'user', content: '<command-name>/model</command-name>' } }),
            line({ type: 'user', isSidechain: true, timestamp: at(), message: { role: 'user', content: 'a sub-agent’s prompt' } }),
            line({ type: 'user', isMeta: true, timestamp: at(), message: { role: 'user', content: 'caveat' } }),
            prompt('second'),
        ];
        const index = new TurnIndex();
        index.add(lines.join(''), 0);
        const second = Buffer.byteLength(lines.slice(0, 6).join(''));
        expect(index.turns).toBe(2);
        expect(index.startOf(-1, 1e9)).toBe(second);
        expect(index.startOf(-2, 1e9)).toBe(0);
        expect(index.startOf(-5, 1e9)).toBe(0);
        expect(index.before(second)).toBe(1);
    });
});

describe('opening a session at its last turns', () => {
    it('sends only the last turns, says what it skipped, and keeps the index current as the log grows', async () => {
        const dir = projectsDir();
        const earlier = prompt('one') + reply('done one') + turnEnd() + prompt('two') + reply('done two') + turnEnd();
        const last = prompt('three') + reply('working', 'tool_use');
        const path = writeLog(dir, 's1', earlier + last);
        const catalog = new Catalog(new ClaudeHome(dir), FAST);
        await catalog.start();
        const hub = new Hub(catalog, FAST);
        closers.push(
            () => hub.close(),
            () => catalog.stop(),
        );

        const messages: ServerMessage[] = [];
        await hub.subscribe('s1', { turns: -1 }, (m) => messages.push(m));
        expect(messages[0]).toMatchObject({
            type: 'history-start',
            offset: Buffer.byteLength(earlier),
            skipped: { bytes: Buffer.byteLength(earlier), turns: 2 },
        });
        expect(messages.flatMap((m) => (m.type === 'lines' ? [m.text] : [])).join('')).toBe(last);

        appendFileSync(path, reply('done three') + turnEnd() + prompt('four'));
        await until(() => messages.some((m) => m.type === 'lines' && m.text.includes('four')));
        const again: ServerMessage[] = [];
        await hub.subscribe('s1', { turns: -1 }, (m) => again.push(m));
        expect(again[0]).toMatchObject({ type: 'history-start', skipped: { turns: 3 } });
        expect(again.flatMap((m) => (m.type === 'lines' ? [m.text] : [])).join('')).toContain('four');
    });
});

describe('the server: HTTP, SSE and the WebSocket', () => {
    const start = async () => {
        const dir = projectsDir();
        const path = writeLog(dir, 's1', title('Served') + prompt('hello') + reply('hi', 'tool_use'));
        const running = await serve({ port: 0, projectsDir: dir, ...FAST });
        closers.push(() => running.close());
        return { path, url: running.url, running };
    };

    it('serves the catalog and a log’s bytes, with ranges', async () => {
        const { url, path } = await start();
        const catalog = (await (await fetch(`${url}/v1/sessions`)).json()) as { protocol: number; sessions: CatalogEntry[] };
        expect(catalog).toMatchObject({ protocol: 1, sessions: [{ id: 's1', title: 'Served', state: 'working', cwd: '/work/app' }] });
        expect(JSON.stringify(catalog)).not.toContain(path);
        const ranged = await fetch(`${url}/v1/sessions/s1/log`, { headers: { Range: 'bytes=0-9' } });
        expect(ranged.status).toBe(206);
        expect((await ranged.text()).length).toBe(10);
    });

    it('refuses other hosts, other origins and bad paths', async () => {
        const { url } = await start();
        expect((await fetch(`${url}/v1/sessions`, { headers: { Origin: 'https://evil.example' } })).status).toBe(403);
        expect((await fetch(`${url}/v1/sessions/..%2f..%2fetc%2fpasswd/log`)).status).toBe(400);
        expect((await fetch(`${url}/v1/sessions/nope/log`)).status).toBe(404);
        const refused = await new Promise<number>((done) => {
            const socket = new WebSocketImpl(`${url.replace('http', 'ws')}/v1/ws`, { headers: { Origin: 'https://evil.example' } });
            socket.on('unexpected-response', (_req, res) => done(res.statusCode ?? 0));
            socket.on('open', () => done(101));
            socket.on('error', () => {});
        });
        expect(refused).toBe(403);
    });

    it('compresses: gzip over SSE, permessage-deflate over the WebSocket', async () => {
        const { url } = await start();
        const controller = new AbortController();
        closers.push(() => controller.abort());
        const sse = await fetch(`${url}/v1/sessions/s1/stream`, { signal: controller.signal, headers: { 'Accept-Encoding': 'gzip' } });
        expect(sse.headers.get('content-encoding')).toBe('gzip');
        const extensions = await new Promise<string>((done) => {
            const socket = new WebSocketImpl(`${url.replace('http', 'ws')}/v1/ws`);
            socket.on('open', () => {
                done(socket.extensions);
                socket.close();
            });
        });
        expect(extensions).toContain('permessage-deflate');
    });

    it('streams one session as Server-Sent Events', async () => {
        const { url, path } = await start();
        const controller = new AbortController();
        closers.push(() => controller.abort());
        const response = await fetch(`${url}/v1/sessions/s1/stream`, { signal: controller.signal });
        const reader = response.body!.getReader();
        let text = '';
        const read = async (marker: string) => {
            while (!text.includes(marker)) text += new TextDecoder().decode((await reader.read()).value);
        };
        await read('event: history-end');
        expect(text).toMatch(/event: hello[\s\S]*id: [\w-]+:\d+\nevent: lines[\s\S]*event: history-end/);
        appendFileSync(path, reply('live line'));
        await read('live line');
        expect(text).toMatch(/"history":false/);
    });

    it('gives a TranscriptClient the list and the sessions over one WebSocket, and resumes after the connection drops', async () => {
        const { url, path, running } = await start();
        const client = new TranscriptClient(`${url.replace('http', 'ws')}/v1/ws`, { reconnect: { minMs: 50, maxMs: 100 } });
        closers.push(() => client.close());
        await until(() => client.sessions.length === 1);
        expect(client.sessions[0]).toMatchObject({ id: 's1', state: 'working' });

        const writes: { text: string; history: boolean }[] = [];
        let historyEnds = 0;
        const sink: TranscriptSink = {
            write: (text, options) => writes.push({ text, history: options?.history === true }),
            historyEnd: () => (historyEnds += 1),
            end: () => {},
            error: (e) => {
                throw e;
            },
        };
        client.open('s1').start(sink);
        await until(() => historyEnds === 1);
        const all = () => writes.map((w) => w.text).join('');
        expect(writes.every((w) => w.history)).toBe(true);

        const live = reply('live over ws');
        appendFileSync(path, live);
        await until(() => all().endsWith(live));
        expect(writes.at(-1)!.history).toBe(false);

        // The server goes away, dropping every connection; one comes back on the same port, and the client
        // reconnects and receives only what it missed, once.
        const port = Number(new URL(url).port);
        await running.close();
        const missed = reply('missed while down');
        appendFileSync(path, missed);
        const before = all();
        const again = await serve({ port, projectsDir: running.conversations.catalog.home.projectsDir, ...FAST });
        closers.push(() => again.close());
        await until(() => all().endsWith(missed), 8000);
        expect(all()).toBe(before + missed);
        expect(historyEnds).toBe(1);
    }, 15_000);

    it('refuses requests and WebSocket upgrades once closed, on a server of your own', async () => {
        const dir = projectsDir();
        writeLog(dir, 's1', prompt('hello') + reply('hi'));
        const conversations = createConversationServer({ projectsDir: dir, ...FAST });
        const server = createServer((req, res) => conversations.handleRequest(req, res));
        server.on('upgrade', (req, socket, head) => void conversations.handleUpgrade(req, socket, head));
        await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
        closers.push(() => new Promise((done) => (server.closeAllConnections(), server.close(done))));
        const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
        await conversations.ready;
        expect((await fetch(`${url}/v1/sessions`)).status).toBe(200);

        conversations.close();
        expect((await fetch(`${url}/v1/sessions`)).status).toBe(503);
        const upgrade = await new Promise<number>((done) => {
            const socket = new WebSocketImpl(`${url.replace('http', 'ws')}/v1/ws`);
            socket.on('unexpected-response', (_req, res) => done(res.statusCode ?? 0));
            socket.on('open', () => done(101));
            socket.on('error', () => {});
        });
        expect(upgrade).toBe(503);
    });

    it('leaves nothing running when it can’t listen', async () => {
        const { url } = await start();
        const stop = vi.spyOn(Catalog.prototype, 'stop');
        closers.push(() => stop.mockRestore());
        await expect(serve({ port: Number(new URL(url).port), projectsDir: projectsDir(), ...FAST })).rejects.toThrow(/EADDRINUSE/);
        expect(stop).toHaveBeenCalledTimes(1);
    });
});

describe('the Vite plugin', () => {
    it('serves nothing unless opted in', () => {
        const before = process.env.CONVERSATIONJS_SESSIONS;
        delete process.env.CONVERSATIONJS_SESSIONS;
        const uses: unknown[] = [];
        conversationsVitePlugin().configureServer({ middlewares: { use: (handler) => uses.push(handler) } });
        expect(uses).toHaveLength(0);
        if (before !== undefined) process.env.CONVERSATIONJS_SESSIONS = before;
    });
});
