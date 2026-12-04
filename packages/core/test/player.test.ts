import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DEFAULT_TIMING, finalFrame, frameAt, Player, SPINNER_GLYPHS } from '../src/player';
import { scriptToJsonl } from '../src/script';
import { lineText } from '../src/text';
import type { Frame, Line, RawRecord } from '../src/types';

const SAMPLE = readFileSync(new URL('../../../fixtures/sample-session.jsonl', import.meta.url), 'utf8');
const T = DEFAULT_TIMING;
const lines = (frame: Frame): Line[] => [...frame.committed.slice(0, frame.committedCount), ...frame.transient];
const texts = (frame: Frame) =>
    lines(frame)
        .filter((line) => line.kind !== 'blank')
        .map((line) => (line.tool ? `${line.tool.name}(${lineText(line)})` : lineText(line)));
const prompt = 'Add retries to the image import job, with a test';

/** A session whose records are split so a test can hold back the tool's result. */
const records = scriptToJsonl({
    cwd: '/w',
    turns: [{ prompt: 'run it', steps: [{ say: 'Running.' }, { tool: 'Bash', input: { command: 'npm test' }, result: 'ok' }, { say: 'Passed.' }] }],
})
    .trim()
    .split('\n');
const resultIndex = records.findIndex((line) => line.includes('"tool_result"'));
const upToTool = records.slice(0, resultIndex).join('\n') + '\n';
const fromResult = records.slice(resultIndex).join('\n') + '\n';

describe('playing a session', () => {
    it('waits with an empty prompt, then types the request a character at a time', () => {
        expect(frameAt(SAMPLE, 0)).toMatchObject({ committedCount: 0, transient: [], status: { kind: 'idle' }, input: '' });
        const typed = frameAt(SAMPLE, T.startHold + 4 * T.typeChar + 1);
        expect(typed.input).toBe('Add r');
        expect(typed.cursor).toBe(true);
    });

    it('commits the prompt on Enter and starts the spinner, its glyph cycling', () => {
        const typeMs = Math.min(prompt.length * T.typeChar, T.typeMax);
        const thinking = frameAt(SAMPLE, T.startHold + typeMs + 10);
        expect(lines(thinking)[0]).toMatchObject({ kind: 'prompt', spans: [{ text: prompt }] });
        expect(thinking.input).toBe('');
        expect(thinking.status).toMatchObject({ kind: 'working', seconds: 0 });
        const player = new Player();
        player.write(SAMPLE);
        player.end();
        player.advance(T.startHold + typeMs + 10);
        const glyphs = new Set<string>();
        for (let step = 0; step < 12; step += 1) {
            player.advance(T.glyph);
            const status = player.frame().status;
            if (status.kind === 'working') glyphs.add(status.glyph);
        }
        expect([...glyphs].sort()).toEqual([...SPINNER_GLYPHS].sort());
    });

    it('streams the words, then shows a tool running with a blinking bullet, then done with its result', () => {
        const player = new Player();
        player.write(SAMPLE);
        player.end();
        const typeMs = Math.min(prompt.length * T.typeChar, T.typeMax);
        player.advance(T.startHold + typeMs + T.think + 5 * T.streamChar);
        const streaming = player.frame();
        expect(streaming.transient).toHaveLength(1);
        expect(lineText(streaming.transient[0]!)).toBe("I'll r");

        // On to the Read call.
        player.advance("I'll read the job first.".length * T.streamChar + T.settle);
        const running = player.frame();
        expect(running.transient[0]).toMatchObject({ kind: 'tool', tool: { name: 'Read', state: 'running' } });
        const blinks = new Set([running.blinkOn]);
        player.advance(T.blink);
        blinks.add(player.frame().blinkOn);
        expect(blinks.size).toBe(2);

        player.advance(T.toolRun);
        const done = player.frame();
        expect(texts(done)).toContain('Read(src/jobs/importImages.ts)');
        expect(texts(done)).toContain('Read 48 lines');
        expect(lines(done).find((line) => line.kind === 'tool')?.tool?.state).toBe('done');
    });

    it('counts the seconds and tokens the log says the turn took, and ends with how long it churned', () => {
        const player = new Player();
        player.write(SAMPLE);
        player.end();
        let last = -1;
        let maxTokens = 0;
        for (let ms = 0; ms < 20_000; ms += 100) {
            player.advance(100);
            const status = player.frame().status;
            if (status.kind === 'working') {
                expect(status.seconds).toBeGreaterThanOrEqual(last);
                last = status.seconds;
                maxTokens = Math.max(maxTokens, status.tokens);
            }
            if (status.kind === 'done') break;
        }
        expect(last).toBeGreaterThan(15);
        expect(maxTokens).toBeGreaterThan(1000);
        const end = finalFrame(SAMPLE);
        expect(end.status).toMatchObject({ kind: 'done', seconds: 25 });
        expect(end.transient).toEqual([]);
        expect(
            lines(end)
                .filter((line) => line.kind === 'tool')
                .map((line) => `${line.tool?.name}(${lineText(line)})`),
        ).toEqual([
            'Read(src/jobs/importImages.ts)',
            'Search(pattern: "retries", path: "src")',
            'Update(src/jobs/importImages.ts)',
            'Write(src/jobs/importImages.test.ts)',
            'Bash(npx stepline test import-product-images)',
            'Update Todos()',
            'Read(src/config.ts)',
            'Update(src/config.ts)',
            'Update(src/jobs/importImages.ts)',
            'Bash(npx stepline test import-product-images)',
        ]);
    });

    it('is deterministic: the same moment always looks the same, and a loop plays again', () => {
        // What is visible (functions, like a block's expand(), are left out).
        expect(JSON.stringify(frameAt(SAMPLE, 9_000))).toBe(JSON.stringify(frameAt(SAMPLE, 9_000)));
        const player = new Player({ loop: true });
        player.write(SAMPLE);
        player.end();
        const duration = player.duration;
        player.advance(duration + 200);
        expect(player.frame().committedCount).toBe(0);
        expect(player.position).toBe(200);
    });

    it('seeks anywhere, forwards and back', () => {
        const player = new Player();
        player.write(SAMPLE);
        player.end();
        player.seek(player.duration);
        const end = player.frame().committedCount;
        expect(end).toBe(finalFrame(SAMPLE).committedCount);
        player.seek(T.startHold + 100);
        expect(player.frame().committedCount).toBe(0);
        expect(player.frame().input.length).toBeGreaterThan(0);
    });
});

describe('following a live log', () => {
    it('blinks a tool until its result is logged, counting on in real time, then carries on', () => {
        const player = new Player();
        player.write(upToTool, { history: true });
        player.historyEnd();
        player.advance(30_000);
        const waiting = player.frame();
        expect(waiting.transient[0]).toMatchObject({ kind: 'tool', tool: { name: 'Bash', state: 'running' } });
        expect(player.isWaiting).toBe(true);
        const before = waiting.status.kind === 'working' ? waiting.status.seconds : -1;
        player.advance(3_000);
        const after = player.frame().status;
        expect(after.kind === 'working' && after.seconds).toBeGreaterThanOrEqual(before + 3);

        player.write(fromResult);
        player.advance(T.settle + 10);
        expect(texts(player.frame())).toContain('Bash(npm test)');
        expect(texts(player.frame())).toContain('ok');
        player.advance(10_000);
        expect(player.frame().status).toMatchObject({ kind: 'done' });
        expect(player.isEnded).toBe(false);
    });

    it('stops blocking when the log ends without the result', () => {
        const player = new Player();
        player.write(upToTool);
        player.advance(20_000);
        expect(player.frame().transient[0]?.tool?.state).toBe('running');
        player.end();
        player.advance(T.settle + 10);
        expect(player.frame().transient).toEqual([]);
        expect(lines(player.frame()).find((line) => line.kind === 'tool')?.tool?.state).toBe('done');
    });

    it('shows the history at once when asked, and animates only what is new', () => {
        const player = new Player({ history: 'instant' });
        player.write(SAMPLE, { history: true });
        player.historyEnd();
        player.advance(1);
        expect(player.frame().committedCount).toBe(finalFrame(SAMPLE).committedCount);
        expect(player.frame().status).toMatchObject({ kind: 'done', seconds: 25 });
    });

    it('animates only the last turns of the history when given a number', () => {
        const player = new Player({ history: 1 });
        player.write(SAMPLE, { history: true });
        player.historyEnd();
        player.advance(1);
        const frame = player.frame();
        expect(texts(frame)).toContain(prompt);
        expect(texts(frame)).not.toContain('Nice. Make the retry count configurable from the environment');
        expect(frame.input.length).toBeGreaterThan(0);
    });

    it('speeds up to stay within maxLag of a log that runs ahead', () => {
        const slow = new Player({ maxLag: 0 });
        const fast = new Player({ maxLag: 2_000 });
        for (const player of [slow, fast]) {
            player.write(SAMPLE);
            player.advance(5_000);
        }
        expect(fast.position).toBeGreaterThan(slow.position * 3);
    });
});

describe('where a record shows', () => {
    it("gives a record's position in the playback, a tool result's at its call, and none for what shows nothing", () => {
        const log = scriptToJsonl({
            cwd: '/w',
            turns: [
                { prompt: 'First', steps: [{ say: 'One.' }] },
                { prompt: 'Second', steps: [{ tool: 'Bash', input: { command: 'ls' }, result: 'a.ts' }] },
            ],
        });
        const records = log
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as RawRecord);
        const player = new Player({ loop: false });
        player.write(log);
        player.end();
        const second = records.find((record) => record.type === 'user' && record.message?.content === 'Second')!;
        const call = records.find((record) => Array.isArray(record.message?.content) && record.message.content.some((block) => block.type === 'tool_use'))!;
        const result = records.find(
            (record) => Array.isArray(record.message?.content) && record.message.content.some((block) => block.type === 'tool_result'),
        )!;
        // The first prompt shows after the opening pause.
        const first = player.positionOf(records.find((record) => record.type === 'user')!)!;
        expect(first).toBeGreaterThan(0);
        const at = player.positionOf(second)!;
        expect(at).toBeGreaterThan(first);
        expect(player.positionOf(call)!).toBeGreaterThan(at);
        expect(player.positionOf(result)).toBe(player.positionOf(call));
        expect(player.positionOf({ type: 'session-owner' })).toBeUndefined();
        player.seek(at);
        expect(player.position).toBe(at);
    });
});
