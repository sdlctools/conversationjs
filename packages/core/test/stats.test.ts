import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Player } from '../src/player';
import { baseModel, contextWindowOf, requestCost } from '../src/pricing';
import { formatTokens } from '../src/text';
import { computeStats, StatsTracker } from '../src/stats';
import type { RawRecord } from '../src/types';

const SAMPLE = readFileSync(new URL('../../../fixtures/sample-session.jsonl', import.meta.url), 'utf8');

let n = 0;
const at = (second: number) => new Date(Date.UTC(2026, 0, 1, 9, 0, second)).toISOString();
const usage = (input: number, cacheRead: number, write1h: number, output: number, extra: Record<string, unknown> = {}) => ({
    input_tokens: input,
    cache_read_input_tokens: cacheRead,
    cache_creation_input_tokens: write1h,
    cache_creation: { ephemeral_5m_input_tokens: 0, ephemeral_1h_input_tokens: write1h },
    output_tokens: output,
    ...extra,
});
const prompt = (second: number, text = 'do it'): RawRecord => ({
    type: 'user',
    uuid: `u${++n}`,
    sessionId: 's',
    timestamp: at(second),
    message: { role: 'user', content: text },
});
const reply = (second: number, id: string, u: object, model = 'claude-opus-5-5', extra: Partial<RawRecord> = {}): RawRecord => ({
    type: 'assistant',
    uuid: `a${++n}`,
    sessionId: 's',
    timestamp: at(second),
    message: { id, role: 'assistant', model, content: [{ type: 'text', text: 'ok' }], stop_reason: 'end_turn', usage: u as never },
    ...extra,
});
const jsonl = (records: readonly RawRecord[]) => records.map((record) => JSON.stringify(record)).join('\n') + '\n';

describe('prices', () => {
    it('prices a request at the list prices, per million tokens', () => {
        const u = { input: 1000, cacheRead: 100_000, cacheWrite5m: 0, cacheWrite1h: 10_000, output: 2000 };
        // 1000·$4 + 100K·$0.20 + 10K·$8 + 2000·$20, per million
        expect(requestCost(u, 'claude-opus-5-5')).toBeCloseTo(0.144, 10);
        expect(requestCost(u, 'claude-opus-5-5', { speed: 'fast' })).toBeCloseTo(0.288, 10);
        expect(requestCost(u, 'claude-opus-5-5', { geo: 'us' })).toBeCloseTo(0.1584, 10);
        expect(requestCost(u, 'claude-sonnet-4-5', { geo: 'us' })).toBeCloseTo(requestCost(u, 'claude-sonnet-4-5')!, 10);
        expect(requestCost(u, 'claude-opus-5-5', { webSearches: 3 })).toBeCloseTo(0.174, 10);
    });

    it("prices Haiku 5.5 by the request's prompt length", () => {
        const short = { input: 50_000, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 1000 };
        const long = { ...short, cacheRead: 60_000 };
        expect(requestCost(short, 'claude-haiku-5-5')).toBeCloseTo((50_000 * 0.1 + 1000 * 0.5) / 1e6, 12);
        expect(requestCost(long, 'claude-haiku-5-5')).toBeCloseTo((50_000 * 0.5 + 60_000 * 0.05 + 1000 * 2.5) / 1e6, 12);
    });

    it('has no price for an unknown model, never $0', () => {
        expect(requestCost({ input: 1, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 1 }, 'gpt-something')).toBeUndefined();
    });

    it('writes token counts the short way', () => {
        expect([950, 1234, 34_000, 999_000, 1_000_000, 1_234_567, 15_000_000].map(formatTokens)).toEqual(['950', '1.2k', '34k', '999k', '1M', '1.2M', '15M']);
    });

    it('prices and sizes model ids by their base model', () => {
        expect(baseModel('claude-opus-5-5[1m]')).toBe('claude-opus-5-5');
        expect(baseModel('claude-sonnet-4-5-20250929')).toBe('claude-sonnet-4-5');
        expect(baseModel('us.anthropic.claude-opus-4-1-20250805-v1:0')).toBe('claude-opus-4-1');
        expect(baseModel('claude-opus-4-5@20251101')).toBe('claude-opus-4-5');
        expect(contextWindowOf('claude-sonnet-4-5')).toBe(200_000);
        expect(contextWindowOf('claude-sonnet-4-5[1m]')).toBe(1_000_000);
        expect(contextWindowOf('claude-haiku-4-5')).toBe(200_000);
        expect(contextWindowOf('claude-fable-5-2')).toBe(1_000_000);
    });
});

describe('a whole conversation’s figures', () => {
    const stats = computeStats(SAMPLE);

    it('counts prompts, turns, requests and tools', () => {
        expect(stats.format).toBe('session');
        // Newer session logs carry stream-json's `session_id` beside `sessionId`, on records such as attachments.
        const first = JSON.stringify({ type: 'attachment', session_id: 's', sessionId: 's', timestamp: '2026-11-20T09:11:00.000Z' });
        expect(computeStats(`${first}\n${SAMPLE}`).format).toBe('session');
        expect(stats.counts).toMatchObject({ prompts: 2, turns: 2, requests: 13, subagentRequests: 0 });
        expect(stats.tools.calls).toBe(10);
        expect(stats.tools.byName[0]).toEqual({ name: 'Edit', calls: 3, errors: 0 });
    });

    it('sizes the context by the last request against the model’s window', () => {
        const last = stats.requests.at(-1)!;
        expect(stats.context.current).toBe(last.usage.input + last.usage.cacheRead + last.usage.cacheWrite1h);
        expect(stats.context.window).toBe(1_000_000);
        expect(stats.context.percent).toBeCloseTo((last.context / 1_000_000) * 100, 10);
        expect(stats.context.peak).toBe(Math.max(...stats.requests.map((request) => request.context)));
    });

    it('costs every request, and the totals are their sum', () => {
        const sum = stats.requests.reduce((total, request) => total + requestCost(request.usage, request.model)!, 0);
        expect(stats.cost).toMatchObject({ complete: true, basis: 'requests', unpricedModels: [] });
        expect(stats.cost.usd).toBeCloseTo(sum, 10);
        expect(stats.requests.at(-1)!.total.costUsd).toBeCloseTo(sum, 10);
        expect(stats.cost.byModel).toHaveLength(1);
    });

    it('breaks it down by turn, with the durations Claude Code measured', () => {
        expect(stats.turns.map((turn) => [turn.index, turn.requests, turn.toolCalls, turn.durationMs])).toEqual([
            [1, 7, 5, 33_500],
            [2, 6, 5, 24_500],
        ]);
        expect(stats.time.activeMs).toBe(58_000);
        expect(stats.cache.hitRate).toBeGreaterThan(0.9);
        expect(stats.cache.warmUntil).toBe(stats.requests.at(-1)!.ts + 60 * 60_000);
    });
});

describe('reading a log as it grows', () => {
    it('updates as chunks arrive, telling subscribers, with each request in its own turn', () => {
        const tracker = new StatsTracker();
        let told = 0;
        tracker.subscribe(() => (told += 1));
        const records = [prompt(0), reply(1, 'm1', usage(3, 0, 20_000, 100)), prompt(10), reply(11, 'm2', usage(3, 20_100, 500, 200))];
        // One chunk with both turns: each request must still land in its own turn.
        tracker.write(jsonl(records).slice(0, 10));
        expect(tracker.snapshot().counts.requests).toBe(0);
        tracker.write(jsonl(records).slice(10));
        const stats = tracker.snapshot();
        expect(told).toBeGreaterThan(0);
        expect(stats.requests.map((request) => request.turn)).toEqual([1, 2]);
        expect(stats.context.current).toBe(20_603);
    });

    it('gives the figures as of any moment', () => {
        const tracker = new StatsTracker();
        tracker.addRecords([prompt(0), reply(1, 'm1', usage(3, 0, 20_000, 100)), prompt(10), reply(11, 'm2', usage(3, 20_100, 500, 200))]);
        expect(tracker.at(Date.parse(at(0)))).toMatchObject({ requests: 0, context: 0, costUsd: 0 });
        expect(tracker.at(Date.parse(at(5)))).toMatchObject({ requests: 1, context: 20_003, turn: 1, window: 1_000_000 });
        const end = tracker.at(Date.parse(at(59)));
        expect(end).toMatchObject({ requests: 2, context: 20_603 });
        expect(end.costUsd).toBeCloseTo(tracker.snapshot().cost.usd, 12);
    });

    it('counts a message once however many lines repeat it, the last usage winning', () => {
        const stats = computeStats(jsonl([prompt(0), reply(1, 'm1', usage(3, 0, 1000, 5)), reply(1, 'm1', usage(3, 0, 1000, 400))]));
        expect(stats.counts.requests).toBe(1);
        expect(stats.tokens.main.output).toBe(400);
    });

    it('keeps sub-agents out of the context, counting them apart', () => {
        const stats = computeStats(
            jsonl([prompt(0), reply(1, 'm1', usage(3, 0, 30_000, 100)), reply(2, 's1', usage(3, 0, 5000, 50), 'claude-haiku-5-5', { isSidechain: true })]),
        );
        expect(stats.counts).toMatchObject({ requests: 1, subagentRequests: 1 });
        expect(stats.context.current).toBe(30_003);
        expect(stats.cost.subagentUsd).toBeGreaterThan(0);
        expect(stats.cost.usd).toBeCloseTo(stats.cost.mainUsd + stats.cost.subagentUsd, 12);
    });

    it('marks a model without prices instead of counting it as free', () => {
        const stats = computeStats(jsonl([prompt(0), reply(1, 'm1', usage(3, 0, 100, 10), 'mystery-model')]));
        expect(stats.cost).toMatchObject({ complete: false, unpricedModels: ['mystery-model'] });
        expect(stats.cost.byModel[0]!.costUsd).toBeUndefined();
        expect(stats.context.window).toBeUndefined();
    });

    it('notes cache misses, compactions and Claude Code’s own totals', () => {
        const stats = computeStats(
            jsonl([
                prompt(0),
                reply(1, 'm1', usage(3, 0, 200_000, 100)),
                prompt(3000),
                // An hour later: the cache expired, everything is written again.
                reply(3001, 'm2', usage(3, 15_000, 186_000, 100)),
                {
                    type: 'system',
                    subtype: 'compact_boundary',
                    uuid: 'c1',
                    timestamp: at(3100),
                    compactMetadata: { trigger: 'auto', preTokens: 201_000, postTokens: 18_000 },
                },
                {
                    type: 'cost-state',
                    totalCostUSD: 9.99,
                    totalDuration: 1234,
                    modelUsage: {
                        'claude-opus-5-5': {
                            inputTokens: 6,
                            outputTokens: 200,
                            cacheReadInputTokens: 15_000,
                            cacheCreationEphemeral1hInputTokens: 386_000,
                            cacheCreationEphemeral5mInputTokens: 0,
                            costUSD: 9.99,
                        },
                    },
                },
            ]),
        );
        expect(stats.cache.misses).toEqual([{ ts: Date.parse(at(3001)), context: 201_003, read: 15_000 }]);
        expect(stats.context.compactions).toEqual([{ ts: Date.parse(at(3100)), trigger: 'auto', preTokens: 201_000, postTokens: 18_000 }]);
        expect(stats.reported).toMatchObject({ source: 'cost-state', costUsd: 9.99, durationMs: 1234 });
        expect(stats.reported!.computedUsd).toBeCloseTo((6 * 4 + 200 * 20 + 15_000 * 0.2 + 386_000 * 8) / 1e6, 10);
        expect(stats.cost.basis).toBe('requests');
    });
});

describe('claude -p stream-json', () => {
    const stream = jsonl([
        { type: 'system', subtype: 'init', session_id: 'run-1', cwd: '/w', model: 'claude-opus-5-5', claude_code_version: '2.1.0' } as RawRecord,
        {
            type: 'assistant',
            uuid: 'x1',
            session_id: 'run-1',
            parent_tool_use_id: null,
            timestamp: at(1),
            message: {
                id: 'm1',
                model: 'claude-opus-5-5',
                role: 'assistant',
                content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'ls' } }],
                usage: usage(2, 16_000, 30_000, 6) as never,
            },
        },
        {
            type: 'user',
            uuid: 'x2',
            session_id: 'run-1',
            parent_tool_use_id: null,
            timestamp: at(2),
            message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'a', is_error: true }] },
        },
        {
            type: 'assistant',
            uuid: 'x3',
            session_id: 'run-1',
            parent_tool_use_id: 't1',
            timestamp: at(3),
            message: { id: 's1', model: 'claude-haiku-5-5', role: 'assistant', content: [{ type: 'text', text: 'sub' }], usage: usage(2, 0, 4000, 3) as never },
        },
        {
            type: 'rate_limit_event',
            uuid: 'x4',
            session_id: 'run-1',
            rate_limit_info: {
                unifiedWindows: {
                    five_hour: { utilization: 0.25, resetsAt: 1795896600, status: 'allowed' },
                    seven_day: { utilization: 0.36, resetsAt: 1796007600, status: 'allowed' },
                },
            },
        },
        {
            type: 'result',
            subtype: 'success',
            uuid: 'x5',
            session_id: 'run-1',
            total_cost_usd: 1.5,
            num_turns: 1,
            duration_ms: 9000,
            modelUsage: {
                'claude-opus-5-5': {
                    inputTokens: 2,
                    outputTokens: 40_000,
                    cacheReadInputTokens: 16_000,
                    cacheCreationEphemeral5mInputTokens: 0,
                    cacheCreationEphemeral1hInputTokens: 30_000,
                    costUSD: 1.5,
                    contextWindow: 200_000,
                },
            },
        } as RawRecord,
    ]);
    const stats = computeStats(stream);

    it('reads the format, its sub-agents and its tool errors', () => {
        expect(stats.format).toBe('stream');
        expect(stats.session).toMatchObject({ sessionId: 'run-1', cwd: '/w', model: 'claude-opus-5-5', version: '2.1.0' });
        expect(stats.counts).toMatchObject({ requests: 1, subagentRequests: 1 });
        expect(stats.tools).toMatchObject({ calls: 1, errors: 1 });
    });

    it('takes the final totals for the cost, since per-request output counts are partial', () => {
        expect(stats.tokens.outputComplete).toBe(false);
        expect(stats.cost.basis).toBe('reported');
        expect(stats.cost.usd).toBeCloseTo((2 * 4 + 40_000 * 20 + 16_000 * 0.2 + 30_000 * 8) / 1e6, 10);
        expect(stats.cost.requestsUsd).toBeLessThan(stats.cost.usd);
    });

    it('takes the context window Claude Code reported, and the plan’s windows', () => {
        expect(stats.context.window).toBe(200_000);
        expect(stats.context.percent).toBeCloseTo((46_002 / 200_000) * 100, 10);
        expect(stats.rateLimits).toMatchObject({ fiveHour: { utilization: 0.25, resetsAt: 1795896600_000 }, sevenDay: { utilization: 0.36 } });
    });
});

describe('figures in step with playback', () => {
    it('tells the moment on screen, and the stats as of then', () => {
        const player = new Player({ stats: true });
        player.write(SAMPLE);
        player.end();
        expect(player.playbackTs).toBeUndefined();
        expect(player.stats!.at(player.playbackTs ?? -Infinity).requests).toBe(0);
        player.advance(12_000);
        const midway = player.stats!.at(player.playbackTs!);
        expect(midway.requests).toBeGreaterThan(0);
        expect(midway.requests).toBeLessThan(13);
        player.advance(player.duration);
        expect(player.stats!.at(player.playbackTs!).requests).toBe(13);
    });
});

describe("Claude Code's token counter", () => {
    it('is the last request’s prompt plus its reply', () => {
        const stats = computeStats(jsonl([prompt(0), reply(1, 'm1', usage(2, 562_498, 1461, 1335))]));
        expect(stats.context).toMatchObject({ current: 563_961, tokens: 565_296 });
        expect(new StatsTracker().at(0).tokens).toBe(0);
    });

    it('reaches the terminal as each message finishes playing, as Claude Code updates it when a reply is done', () => {
        const player = new Player({ stats: true });
        player.write(SAMPLE);
        player.end();
        expect(player.frame().tokens).toBeUndefined();
        player.advance(12_000);
        const midway = player.frame().tokens!;
        // One of the requests' counts: the last message fully played. The stats at this moment already count the one playing.
        expect(player.stats!.snapshot().requests.map((request) => request.tokens)).toContain(midway);
        expect(midway).toBeLessThanOrEqual(player.stats!.at(player.playbackTs!).tokens);
        player.advance(player.duration);
        expect(player.frame().tokens).toBe(player.stats!.snapshot().context.tokens);
        expect(player.frame().tokens).toBeGreaterThan(midway);
    });

    it('is not lost when a message starts with an empty (redacted) thinking block', () => {
        const thinking: RawRecord = {
            ...reply(1, 'm1', usage(2, 1000, 10, 50)),
            message: {
                id: 'm1',
                role: 'assistant',
                model: 'claude-opus-5-5',
                content: [{ type: 'thinking', thinking: '' }],
                usage: usage(2, 1000, 10, 50) as never,
            },
        };
        const text = reply(1, 'm1', usage(2, 1000, 10, 50));
        const player = new Player();
        player.addRecords([prompt(0), thinking, text]);
        player.end();
        player.advance(player.duration);
        expect(player.events.find((event) => event.type === 'text')).toMatchObject({ outputTokens: 50, totalTokens: 1062 });
        expect(player.frame().tokens).toBe(1062);
    });
});

describe('figures from part of a log', () => {
    it('keeps turn numbers absolute and says its totals are partial', () => {
        const tracker = new StatsTracker();
        tracker.skip({ bytes: 5000, turns: 6 });
        tracker.addRecords([prompt(0), reply(1, 'm1', usage(3, 40_000, 100, 10))]);
        const stats = tracker.snapshot();
        expect(stats.skipped).toEqual({ bytes: 5000, turns: 6 });
        expect(stats.requests[0]!.turn).toBe(7);
        expect(stats.context.current).toBe(40_103);
    });

    it('reaches the player and its stats from the source', () => {
        const player = new Player({ stats: true });
        player.connect({
            live: true,
            start: (sink) => {
                sink.info?.({ skipped: { bytes: 100, turns: 2 } });
                sink.write(jsonl([prompt(0), reply(1, 'm1', usage(3, 0, 10, 5))]), { history: true });
                sink.historyEnd();
                return () => {};
            },
        });
        expect(player.skipped).toEqual({ bytes: 100, turns: 2 });
        expect(player.stats!.snapshot()).toMatchObject({ skipped: { turns: 2 }, requests: [{ turn: 3 }] });
    });
});
