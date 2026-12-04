import { describe, expect, it } from 'vitest';
import { TranscriptParser } from '../src/parser';
import { Player } from '../src/player';
import { scriptToLogs } from '../src/script';
import { lineText } from '../src/text';
import { BUILTIN_TOOLS, DEFAULT_LIMITS, presentTool, toolContext } from '../src/tools';
import type { RawRecord, ToolEvent } from '../src/types';

const logs = scriptToLogs({
    cwd: '/w',
    turns: [
        {
            prompt: 'review the module',
            steps: [
                {
                    agent: 'Survey the module',
                    type: 'Explore',
                    steps: [
                        { tool: 'Read', input: { file_path: '/w/a.ts' }, lines: 10 },
                        { tool: 'Read', input: { file_path: '/w/b.ts' }, lines: 10 },
                        { tool: 'Grep', input: { pattern: 'TODO' }, detail: { mode: 'content', numLines: 3 } },
                        { tool: 'Bash', input: { command: 'npm test' }, result: 'ok' },
                        { say: 'Two TODOs, tests pass.' },
                    ],
                    result: 'Two TODOs, tests pass.',
                },
                { say: 'The survey found two TODOs.' },
            ],
        },
    ],
});
const jsonl = (records: readonly RawRecord[]) => records.map((r) => JSON.stringify(r)).join('\n') + '\n';
const agent = logs.agents[0]!;
const resultAt = logs.main.findIndex((r) => r.type === 'user' && JSON.stringify(r.message).includes('tool_result'));
const ctx = toolContext('/w', DEFAULT_LIMITS, BUILTIN_TOOLS);
const show = (lines: ReturnType<typeof presentTool>) => lines.map((line) => (line.tool ? `${line.tool.name}(${lineText(line)})` : lineText(line)));

describe('sub-agents', () => {
    it('writes a sub-agent’s own log, as Claude Code does', () => {
        expect(logs.agents).toHaveLength(1);
        expect(agent).toMatchObject({ description: 'Survey the module', agentType: 'Explore' });
        expect(agent.records.every((r) => r.isSidechain === true && r.agentId === agent.id)).toBe(true);
    });

    it('shows a running Agent call’s latest tool calls, and how many came before', () => {
        const parser = new TranscriptParser();
        parser.write(jsonl(logs.main.slice(0, resultAt)));
        parser.write(jsonl(agent.records), { agent: { id: agent.id, toolUseId: agent.toolUseId } });
        const call = parser.events.find((e): e is ToolEvent => e.type === 'tool' && e.name === 'Agent')!;
        expect(call.subagent?.tools.map((t) => t.name)).toEqual(['Read', 'Read', 'Grep', 'Bash']);
        expect(show(presentTool(call, BUILTIN_TOOLS, ctx, true))).toEqual([
            'Explore(Survey the module)',
            'Read(b.ts)',
            'Search(pattern: "TODO")',
            'Bash(npm test)',
            '+1 more tool use',
        ]);
    });

    it('sums a finished one up, and lists all it did when expanded', () => {
        const parser = new TranscriptParser();
        parser.write(jsonl(logs.main));
        // No server tags: the call's result names the agent, which links it.
        parser.write(jsonl(agent.records), { agent: { id: agent.id } });
        const call = parser.events.find((e): e is ToolEvent => e.type === 'tool' && e.name === 'Agent')!;
        const [header, done] = presentTool(call, BUILTIN_TOOLS, ctx, false);
        expect(lineText(done!)).toMatch(/^Done \(4 tool uses · \d+ tokens · \d+s\)$/);
        expect(show(header!.expand!() as ReturnType<typeof presentTool>).slice(2)).toEqual([
            'Read(a.ts)',
            'Read(b.ts)',
            'Search(pattern: "TODO")',
            'Bash(npm test)',
        ]);
    });

    it('plays it: the running call’s progress moves as the sub-agent’s log arrives', () => {
        const player = new Player();
        player.write(jsonl(logs.main.slice(0, resultAt)));
        player.advance(60_000);
        const running = () => player.frame().transient.map((line) => (line.tool ? line.tool.name : lineText(line)));
        expect(running()).toEqual(['Explore']);
        player.write(jsonl(agent.records.slice(0, 4)), { agent: { id: agent.id, toolUseId: agent.toolUseId } });
        expect(running()).toEqual(['Explore', 'Read(a.ts)', 'Read(b.ts)']);
        expect(player.frame().transient[1]).toMatchObject({ kind: 'result', first: true });
    });
});
