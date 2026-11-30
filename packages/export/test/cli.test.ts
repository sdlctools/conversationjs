import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scriptToJsonl } from '@conversationjs/core';
import { run, USAGE } from '../src/node/cli';
import { decodeGif } from './gif-decode';
import { FONTS_DIR } from './helpers';

const SAMPLE_PATH = resolve(__dirname, '../../../fixtures/sample-session.jsonl');
const dir = mkdtempSync(join(tmpdir(), 'cvj-export-'));
const io = (stdin?: string) => {
    const out: string[] = [];
    const err: string[] = [];
    return {
        io: {
            stdout: { write: (s: string) => out.push(s) },
            stderr: { write: (s: string) => err.push(s) },
            ...(stdin !== undefined ? { stdin: [stdin] } : {}),
        },
        out: () => out.join(''),
        err: () => err.join(''),
    };
};

describe('conversationjs-export', () => {
    it('prints its usage', async () => {
        const t = io();
        expect(await run(['--help'], t.io)).toBe(0);
        expect(t.out()).toBe(USAGE);
    });

    it('refuses what it cannot do, with exit code 2', async () => {
        for (const argv of [
            [],
            [SAMPLE_PATH],
            [SAMPLE_PATH, '-o', 'x.gif', '--turns', 'some'],
            [SAMPLE_PATH, '-o', 'x.gif', '--dir', 'up'],
            [SAMPLE_PATH, '-o', 'x.gif', '--font', 'comic'],
        ]) {
            const t = io();
            expect(await run(argv, t.io)).toBe(2);
            expect(t.err()).toContain('Usage:');
        }
    });

    it('writes the GIF and says what it did', async () => {
        const out = join(dir, 'sample.gif');
        const t = io();
        expect(await run([SAMPLE_PATH, '-o', out], t.io)).toBe(0);
        const gif = decodeGif(readFileSync(out));
        expect(gif.frames.length).toBeGreaterThan(200);
        expect(t.err()).toMatch(/2 turns, all animated, 39 s of playback, 928×608/);
        expect(t.err()).toMatch(/Wrote .*sample\.gif: 0\.6 MB, 274 frames/);
    });

    it('takes the options: size, theme, font, a font file, direction, no title bar', async () => {
        const out = join(dir, 'options.gif');
        const t = io();
        const code = await run(
            [SAMPLE_PATH, '-o', out, '--cols', '60', '--rows', '10', '--theme', 'light', '--font', 'jetbrains-mono', '--dir', 'rtl', '--no-title-bar', '-q'],
            t.io,
        );
        expect(code).toBe(0);
        expect(t.err()).toBe('');
        const gif = decodeGif(readFileSync(out));
        expect(gif.width).toBe(28 + 60 * 9);
        // The light theme's background.
        expect(gif.palette[gif.frames[0]!.composite[0]!]).toEqual([255, 255, 255]);
        const own = join(dir, 'own-font.gif');
        expect(await run([SAMPLE_PATH, '-o', own, '--font-file', `${FONTS_DIR}/JetBrainsMono-Regular.ttf`, '-q'], io().io)).toBe(0);
    });

    it('reads stdin, and shapes Arabic', async () => {
        const log = scriptToJsonl({ turns: [{ prompt: 'مرحبا بالعالم', steps: [{ say: 'لا إله إلا الله، كتاب.' }] }] });
        const out = join(dir, 'arabic.gif');
        const t = io(log);
        expect(await run(['-', '-o', out, '--dir', 'auto'], t.io)).toBe(0);
        expect(t.err()).not.toMatch(/boxes/);
        expect(decodeGif(readFileSync(out)).frames.length).toBeGreaterThan(10);
    });

    it('stops at --max-mb, with exit code 3 and advice', async () => {
        const t = io();
        expect(await run([SAMPLE_PATH, '-o', join(dir, 'big.gif'), '--max-mb', '0.1'], t.io)).toBe(3);
        expect(t.err()).toMatch(/passed 0\.1 MB; try fewer --turns/);
    });
});
