import { describe, expect, it } from 'vitest';
import { Player } from '../src/player';
import { scriptToJsonl } from '../src/script';
import { lineText, markdownLines, relativePath, revealLines } from '../src/text';
import { BUILTIN_TOOLS, DEFAULT_LIMITS, presentTool, toolContext } from '../src/tools';
import type { ToolEvent } from '../src/types';

const ctx = toolContext('/w', DEFAULT_LIMITS);
const tool = (name: string, input: Record<string, unknown>, result?: Partial<NonNullable<ToolEvent['result']>>): ToolEvent => ({
    type: 'tool',
    id: 'x',
    ts: 0,
    toolUseId: 't',
    name,
    input,
    result: result ? { text: '', isError: false, images: 0, ts: 0, ...result } : undefined,
});
const show = (event: ToolEvent, running = false) =>
    presentTool(event, BUILTIN_TOOLS, ctx, running).map((line) => `${line.kind}:${line.tool ? `${line.tool.state}:${line.tool.name}(` : ''}${lineText(line)}`);

describe('how tool calls look', () => {
    it('shows an edit as Update with its diff, numbered', () => {
        const event = tool(
            'Edit',
            { file_path: '/w/src/a.ts', old_string: 'a', new_string: 'b' },
            { detail: { structuredPatch: [{ oldStart: 7, newStart: 7, lines: [' keep', '-a', '+b', '+c'] }] } },
        );
        expect(show(event)).toEqual([
            'tool:done:Update(src/a.ts',
            'result:Updated src/a.ts with 2 additions and 1 removal',
            'diff-ctx:keep',
            'diff-del:a',
            'diff-add:b',
            'diff-add:c',
        ]);
        expect(presentTool(event, BUILTIN_TOOLS, ctx, false)[4]?.lineNo).toBe(8);
    });

    it('shows a running call as its header alone', () => {
        expect(show(tool('Read', { file_path: '/w/x.md' }), true)).toEqual(['tool:running:Read(x.md']);
    });

    it('cuts long output to a few lines and says how many were left out', () => {
        const stdout = Array.from({ length: 10 }, (_, index) => `line ${index}`).join('\n');
        expect(show(tool('Bash', { command: 'seq 10' }, { text: stdout, detail: { stdout, stderr: '' } }))).toEqual([
            'tool:done:Bash(seq 10',
            'result:line 0',
            'result:line 1',
            'result:line 2',
            'result:line 3',
            'more:… +6 lines (ctrl+o to expand)',
        ]);
    });

    it('marks a failed call as an error', () => {
        const lines = presentTool(tool('Bash', { command: 'false' }, { text: 'Exit code 1', isError: true }), BUILTIN_TOOLS, ctx, false);
        expect(lines[0]?.tool?.state).toBe('error');
        expect(lines[1]).toMatchObject({ kind: 'result', error: true });
    });

    it('names MCP tools after their server, and shows anything else generically', () => {
        expect(show(tool('mcp__github__create_issue', { title: 'Bug', labels: ['x'] }, { text: 'Created #4' }))).toEqual([
            'tool:done:github - create_issue (MCP)(title: "Bug"',
            'result:Created #4',
        ]);
    });

    it('lets a presenter be replaced, or a tool hidden', () => {
        const jsonl = scriptToJsonl({
            turns: [
                {
                    prompt: 'p',
                    steps: [
                        { tool: 'Deploy', input: { env: 'prod' }, result: 'ok' },
                        { tool: 'ToolSearch', input: { query: 'x' }, result: 'y' },
                    ],
                },
            ],
        });
        const player = new Player({
            tools: {
                Deploy: {
                    title: () => 'Ship',
                    arg: (input) => String(input.env),
                    result: () => [{ kind: 'result', first: true, spans: [{ text: '🚀 shipped' }] }],
                },
                ToolSearch: { hidden: true },
            },
        });
        player.write(jsonl);
        player.end();
        player.advance(player.duration);
        const text = player.frame().committed.map((line) => (line.tool ? `${line.tool.name}(${lineText(line)})` : lineText(line)));
        expect(text).toContain('Ship(prod)');
        expect(text).toContain('🚀 shipped');
        expect(text.join()).not.toContain('ToolSearch');
    });
});

describe('a tool call, short and expanded', () => {
    const command = Array.from({ length: 15 }, (_, index) => `# line ${index + 1}`).join('\n');
    const stdout = Array.from({ length: 30 }, (_, index) => `output ${index + 1}`).join('\n');
    const long = tool('Bash', { command }, { text: stdout, detail: { stdout, stderr: '' } });

    it('is short by default, every line marked with its block', () => {
        const lines = presentTool(long, BUILTIN_TOOLS, ctx, false);
        expect(lineText(lines[0]!)).toBe('# line 1 …');
        expect(lines.map((line) => line.kind)).toEqual(['tool', 'result', 'result', 'result', 'result', 'more']);
        expect(new Set(lines.map((line) => line.block))).toEqual(new Set(['x']));
    });

    it('expands to the whole command and every output line, built once and only when asked', () => {
        const [header] = presentTool(long, BUILTIN_TOOLS, ctx, false);
        const full = header!.expand!();
        expect(lineText(full[0]!)).toBe(command);
        expect(full.filter((line) => line.kind === 'result')).toHaveLength(30);
        expect(full.some((line) => line.kind === 'more')).toBe(false);
        expect(header!.expand!()).toBe(full);
    });

    it('has nothing to expand when nothing was shortened', () => {
        const [header] = presentTool(tool('Bash', { command: 'ls' }, { text: 'a\nb', detail: { stdout: 'a\nb', stderr: '' } }), BUILTIN_TOOLS, ctx, false);
        expect(header!.expand).toBeUndefined();
    });

    it('shows what a Read read, expanded', () => {
        const [header] = presentTool(
            tool('Read', { file_path: '/w/a.ts' }, { text: '1\tconst a = 1;\n2\tconst b = 2;', detail: { file: { numLines: 2 } } }),
            BUILTIN_TOOLS,
            ctx,
            false,
        );
        expect(header!.expand!().map(lineText)).toEqual(['a.ts', 'Read 2 lines', '1\tconst a = 1;', '2\tconst b = 2;']);
    });
});

describe('the assistant’s words', () => {
    it('renders light Markdown as styled spans', () => {
        const [heading, item, , code] = markdownLines('# Plan\n- use **bold** and `code`\n\n```\nconst a = 1;\n```');
        expect(heading?.spans).toEqual([{ text: 'Plan', style: 'bold' }]);
        expect(item?.spans).toEqual([{ text: '- use ' }, { text: 'bold', style: 'bold' }, { text: ' and ' }, { text: 'code', style: 'code' }]);
        expect(code?.spans).toEqual([{ text: 'const a = 1;', style: 'code' }]);
    });

    it('reveals styled lines a character at a time', () => {
        const lines = markdownLines('ab **cd**\nef');
        expect(revealLines(lines, 4).map(lineText)).toEqual(['ab c']);
        expect(revealLines(lines, 6).map(lineText)).toEqual(['ab cd', '']);
        expect(revealLines(lines, 7).map(lineText)).toEqual(['ab cd', 'e']);
    });
});

describe('paths, relative to the session', () => {
    it('drops the cwd from absolute paths, and from paths in a home folder shown as ~', () => {
        expect(relativePath('/w/app/src/a.ts', '/w/app')).toBe('src/a.ts');
        expect(relativePath('~/app/src/a.ts', '~/app')).toBe('src/a.ts');
        expect(relativePath('~/other/a.ts', '~/app')).toBe('~/other/a.ts');
        expect(relativePath('src/a.ts', '~/app')).toBe('src/a.ts');
    });
});
