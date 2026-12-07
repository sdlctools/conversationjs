import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { finalFrame, Player, type PlayerOptions } from '../src/player';
import { scriptToJsonl, type SessionScript } from '../src/script';
import { markKey, markLine, searchPattern, searchText, TranscriptSearch, type SearchQuery } from '../src/search';
import type { Line } from '../src/types';

const SAMPLE = readFileSync(new URL('../../../fixtures/sample-session.jsonl', import.meta.url), 'utf8');

const SESSION: SessionScript = {
    cwd: '/w',
    turns: [
        {
            prompt: 'Run the tests, then fix the error',
            steps: [
                { think: 'The error is probably in the retry loop.' },
                { say: 'Running the tests.' },
                { tool: 'Bash', input: { command: 'npm test' }, result: ['line 1', 'line 2', 'line 3', 'line 4', 'line 5', 'the error is here'].join('\n') },
                { say: 'Found the **error**: a missing await.' },
            ],
        },
        { prompt: 'كَتَبَ الولدُ الدرسَ', steps: [{ say: 'كتب الولد درسا. Café crème, cafe.' }] },
    ],
};

const playerOf = (jsonl: string, options: PlayerOptions = {}): Player => {
    const player = new Player(options);
    player.write(jsonl);
    player.end();
    return player;
};

const find = (query: SearchQuery, options: PlayerOptions & { expandable?: boolean } = {}) => {
    const { expandable, ...playerOptions } = options;
    const search = new TranscriptSearch(playerOf(scriptToJsonl(SESSION), playerOptions), { expandable });
    search.set(query);
    return search;
};

/** The text of each match, as found. */
const found = (search: TranscriptSearch) => search.matches.map((match) => search.lineText(match).slice(match.start, match.end));

describe("the player's settled lines", () => {
    it("are the finished replay's committed lines, index for index, blank lines left out", () => {
        for (const jsonl of [SAMPLE, scriptToJsonl(SESSION)]) {
            for (const options of [{}, { showThinking: true }, { history: 'instant' as const }]) {
                const frame = finalFrame(jsonl, options);
                const settled = playerOf(jsonl, options).settledLines();
                const committed = frame.committed.slice(0, frame.committedCount);
                expect(settled.map(({ index }) => index)).toEqual(committed.flatMap((line, index) => (line.kind === 'blank' ? [] : [index])));
                for (const { line, index } of settled) expect(searchText(line)).toBe(searchText(committed[index]!));
            }
        }
    });

    it('say where each line settles: seeking there shows it', () => {
        const player = playerOf(SAMPLE);
        for (const { index, at } of player.settledLines()) {
            player.seek(at);
            expect(player.frame().committedCount).toBeGreaterThan(index);
            if (at === 0) continue;
            player.seek(at - 1);
            expect(player.frame().committedCount).toBeLessThanOrEqual(index);
        }
    });

    it('stop before a tool still waiting for its result, and go on once it arrives', () => {
        const records = scriptToJsonl(SESSION).trim().split('\n');
        const resultAt = records.findIndex((record) => record.includes('"tool_result"'));
        const player = new Player();
        player.write(records.slice(0, resultAt).join('\n') + '\n');
        const before = player.settledLines().map(({ line }) => searchText(line));
        expect(before).toContain('Running the tests.');
        expect(before.some((text) => text.startsWith('Bash'))).toBe(false);
        player.write(records.slice(resultAt).join('\n') + '\n');
        expect(player.settledLines().some(({ line }) => searchText(line) === 'Bash(npm test)')).toBe(true);
    });
});

describe('searching a session', () => {
    it('finds every match in the whole session, case-insensitive, with where to seek', () => {
        const search = find({ query: 'ERROR' });
        expect(found(search)).toEqual(['error', 'error', 'error']);
        // The prompt, the tool's last result line (inside the collapsed block), the assistant's text.
        expect(search.matches[1]).toMatchObject({ sub: expect.any(Number) });
        for (const match of search.matches) expect(match.at).toBeGreaterThan(0);
        expect(search.matches.map(({ at }) => at)).toEqual([...search.matches.map(({ at }) => at)].sort((a, b) => a - b));
    });

    it("Messages: only the prompts and the assistant's text", () => {
        expect(found(find({ query: 'error', scope: 'messages' }))).toEqual(['error', 'error']);
        expect(find({ query: 'npm', scope: 'messages' }).matches).toEqual([]);
    });

    it('Everything: tool calls by name and argument, and thinking only when it is shown', () => {
        expect(found(find({ query: 'bash(npm' }))).toEqual(['Bash(npm']);
        expect(find({ query: 'retry loop' }).matches).toEqual([]);
        expect(found(find({ query: 'retry loop' }, { showThinking: true }))).toEqual(['retry loop']);
    });

    it("searches a collapsed block's full lines when blocks expand, and only its short lines when not", () => {
        const expanding = find({ query: 'the error is here' });
        expect(expanding.matches).toHaveLength(1);
        expect(expanding.matches[0]!.sub).toBeGreaterThan(0);
        expect(find({ query: 'the error is here' }, { expandable: false }).matches).toEqual([]);
        expect(find({ query: 'line 1' }, { expandable: false }).matches).toHaveLength(1);
    });

    it('Match case, Whole word, Regular expression', () => {
        expect(found(find({ query: 'Run', matchCase: true }))).toEqual(['Run', 'Run']);
        expect(found(find({ query: 'run', matchCase: true }))).toEqual([]);
        expect(found(find({ query: 'test', wholeWord: true }))).toEqual(['test']);
        expect(found(find({ query: 'test' }))).toEqual(['test', 'test', 'test']);
        expect(found(find({ query: 'line \\d', regex: true }, { expandable: false }))).toEqual(['line 1', 'line 2', 'line 3', 'line 4']);
        expect(found(find({ query: 'a.c', regex: false }))).toEqual([]);
    });

    it('reports an invalid pattern instead of matches, and skips zero-length ones', () => {
        const invalid = find({ query: 'error(', regex: true });
        expect(invalid.error).toBeTruthy();
        expect(invalid.matches).toEqual([]);
        expect(find({ query: 'z*', regex: true }).matches).toEqual([]);
        expect(find({ query: '^', regex: true }).matches).toEqual([]);
        expect(searchPattern({ query: '' })).toBeUndefined();
    });

    it('Arabic: plain search skips the vowel marks, and whole words know Arabic and accented letters', () => {
        expect(found(find({ query: 'كتب' }))).toEqual(['كَتَبَ', 'كتب']);
        expect(found(find({ query: 'كَتَب' }))).toEqual(['كَتَبَ', 'كتب']);
        expect(found(find({ query: 'الدرس', wholeWord: true }))).toEqual(['الدرسَ']);
        expect(found(find({ query: 'درس', wholeWord: true }))).toEqual([]);
        expect(found(find({ query: 'caf', wholeWord: true }))).toEqual([]);
        expect(found(find({ query: 'cafe', wholeWord: true }))).toEqual(['cafe']);
    });

    it("steps through the matches, wrapping, and flags the current one in its line's marks", () => {
        const search = find({ query: 'error' });
        expect(search.current).toBeUndefined();
        expect(search.step(-1)).toBe(search.matches[2]);
        expect(search.step(1)).toBe(search.matches[0]);
        const first = search.matches[0]!;
        expect(search.marks(markKey(first.line, first.sub))).toEqual([{ start: first.start, end: first.end, current: true }]);
        search.step(1);
        expect(search.marks(markKey(first.line, first.sub))![0]!.current).toBe(false);
        search.set({ query: 'error', matchCase: true });
        expect(search.current).toBeUndefined();
    });

    it('in a live log, adds the new matches and keeps the current one', () => {
        const records = scriptToJsonl(SESSION).trim().split('\n');
        const second = records.findIndex((record) => record.includes('كَتَبَ'));
        const player = new Player();
        player.write(records.slice(0, second).join('\n') + '\n');
        const search = new TranscriptSearch(player);
        search.set({ query: 'e' });
        const before = search.matches.length;
        search.step(1);
        const current = search.step(1);
        expect(search.refresh()).toBe(false);
        player.write(records.slice(second).join('\n') + '\n');
        expect(search.refresh()).toBe(true);
        expect(search.matches.length).toBeGreaterThan(before);
        expect(search.current).toBe(1);
        expect(search.currentMatch).toBe(current);
        expect(found(search).slice(before)).toContain('e');
    });

    it('stops at the limit and says so', () => {
        const search = new TranscriptSearch(playerOf(scriptToJsonl(SESSION)), { limit: 2 });
        search.set({ query: 'e' });
        expect(search.matches).toHaveLength(2);
        expect(search.truncated).toBe(true);
    });
});

describe('marking a line', () => {
    const line: Line = { kind: 'text', spans: [{ text: 'Found the ' }, { text: 'error', style: 'bold' }, { text: ': done' }] };

    it('splits the spans at the matches, keeping their styles', () => {
        const { spans } = markLine(line, [
            { start: 6, end: 13, current: false },
            { start: 17, end: 19, current: true },
        ]);
        expect(spans).toEqual([
            { text: 'Found ' },
            { text: 'the ', mark: 'match' },
            { text: 'err', style: 'bold', mark: 'match' },
            { text: 'or', style: 'bold' },
            { text: ': ' },
            { text: 'do', mark: 'current' },
            { text: 'ne' },
        ]);
    });

    it("marks a tool's name and argument, as search reads them", () => {
        const tool: Line = { kind: 'tool', tool: { name: 'Bash', state: 'done' }, spans: [{ text: 'npm test' }] };
        const marked = markLine(tool, [{ start: 2, end: 8, current: false }]);
        expect(marked.name).toEqual([{ text: 'Ba' }, { text: 'sh', mark: 'match' }]);
        expect(marked.spans).toEqual([{ text: 'npm', mark: 'match' }, { text: ' test' }]);
    });

    it('leaves a line without matches as it is', () => {
        expect(markLine(line, undefined).spans).toBe(line.spans);
    });
});
