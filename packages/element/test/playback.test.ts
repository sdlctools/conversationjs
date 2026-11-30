import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { Playback, type PlaybackEnvironment } from '../src/playback';

const SAMPLE = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');

/** Animation frames on a clock the test moves, and a reduced-motion setting it can flip. */
function environment(reduced = false) {
    let now = 0;
    let next = 1;
    const pending = new Map<number, (now: number) => void>();
    const listeners = new Set<() => void>();
    const query = {
        matches: reduced,
        addEventListener: (_: 'change', listener: () => void) => void listeners.add(listener),
        removeEventListener: (_: 'change', listener: () => void) => void listeners.delete(listener),
    };
    const env: PlaybackEnvironment = {
        requestFrame: (callback) => (pending.set(next, callback), next++),
        cancelFrame: (handle) => void pending.delete(handle),
        reducedMotionQuery: () => query,
    };
    /** Runs `ms` of animation frames, 16 ms apart. */
    const run = (ms: number) => {
        for (let t = 0; t < ms; t += 16) {
            now += 16;
            const due = [...pending.values()];
            pending.clear();
            for (const callback of due) callback(now);
        }
    };
    const setReduced = (value: boolean) => {
        query.matches = value;
        for (const listener of listeners) listener();
    };
    return { env, run, setReduced, scheduled: () => pending.size };
}

describe('Playback', () => {
    it('plays as soon as it has a log, on animation frames', () => {
        const { env, run } = environment();
        const playback = new Playback({}, env);
        playback.setSource(SAMPLE);
        expect(playback.status).toBe('playing');
        run(2000);
        expect(playback.position).toBeGreaterThan(1500);
        expect(playback.frame.input.length).toBeGreaterThan(3);
        expect(playback.meta.title).toBe('Retries for the image import job');
    });

    it('keeps play or pause when it seeks', () => {
        const { env, run } = environment();
        const playback = new Playback({ autoPlay: false }, env);
        playback.setSource(SAMPLE);
        expect(playback.status).toBe('paused');
        playback.seek(20_000);
        run(500);
        expect(playback.position).toBe(20_000);
        expect(playback.playing).toBe(false);
        playback.play();
        playback.seek(5_000);
        expect(playback.playing).toBe(true);
        run(500);
        expect(playback.position).toBeGreaterThan(5_000);
    });

    it('starts at startAt; restart goes back to 0', () => {
        const { env } = environment();
        const playback = new Playback({ autoPlay: false, startAt: 28_000 }, env);
        playback.setSource(SAMPLE);
        expect(playback.position).toBe(28_000);
        playback.restart();
        expect(playback.position).toBe(0);
    });

    it('starts paused on the settled session for a reader who asks for less motion, and plays when asked', () => {
        const { env } = environment(true);
        const playback = new Playback({}, env);
        playback.setSource(SAMPLE);
        expect(playback.playing).toBe(false);
        expect(playback.frame.status).toMatchObject({ kind: 'done', seconds: 25 });
        playback.play();
        expect(playback.playing).toBe(true);
    });

    it('plays anyway with reducedMotion: ignore', () => {
        const { env } = environment(true);
        const playback = new Playback({ reducedMotion: 'ignore' }, env);
        playback.setSource(SAMPLE);
        expect(playback.playing).toBe(true);
    });

    it('starts over when play is pressed at the end of a finished log', () => {
        const { env } = environment();
        const playback = new Playback({ autoPlay: false }, env);
        playback.setSource(SAMPLE);
        playback.skipToEnd();
        playback.seek(playback.duration + 10);
        expect(playback.status).toBe('ended');
        playback.play();
        expect(playback.position).toBe(0);
        expect(playback.status).toBe('playing');
    });

    it('changes speed in place, and starts a new player for the timeline options', () => {
        const { env } = environment();
        const playback = new Playback({ autoPlay: false }, env);
        playback.setSource(SAMPLE);
        const first = playback.player;
        playback.setOptions({ autoPlay: false, speed: 2 });
        expect(playback.player).toBe(first);
        expect(first!.options.speed).toBe(2);
        playback.setOptions({ autoPlay: false, speed: 2, history: 'instant' });
        expect(playback.player).not.toBe(first);
        expect(playback.speed).toBe(2);
    });

    it('tells listeners what changed, and stops asking for frames when paused or destroyed', () => {
        const { env, run, scheduled } = environment();
        const playback = new Playback({}, env);
        const changes: string[] = [];
        playback.subscribe((change) => changes.push(change));
        playback.setSource(SAMPLE);
        run(1000);
        expect(changes).toContain('frame');
        expect(changes).toContain('state');
        playback.pause();
        expect(scheduled()).toBe(0);
        playback.play();
        expect(scheduled()).toBe(1);
        playback.destroy();
        expect(scheduled()).toBe(0);
    });
});
