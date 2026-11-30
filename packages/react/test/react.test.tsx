import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { frameAt, fromText, Terminal, TranscriptPlayer, useTranscriptPlayer, type TranscriptSource } from '../src/index';
import { setReducedMotion } from './setup';

const SAMPLE = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');

describe('the terminal', () => {
    it('draws a frame: prompt, a running tool with its bullet blinking, the status line', () => {
        // ~5s in: the Read call is running.
        const frame = frameAt(SAMPLE, 5_000);
        const { container } = render(<Terminal frame={frame} title="~/stepline — claude" />);
        expect(screen.getByRole('figure', { name: 'Claude Code session' })).toBeInTheDocument();
        expect(container.querySelector('.cvj-line.cvj-prompt')).toHaveTextContent('Add retries to the image import job, with a test');
        expect(container.querySelector('[data-state="running"]')).toHaveTextContent('Read(src/jobs/importImages.ts)');
        expect(screen.getByTestId('cvj-status')).toHaveTextContent(/esc to interrupt/);
        expect(container.querySelector('.cvj-lines')).toHaveAttribute('aria-hidden', 'true');
        expect(container.querySelector('.cvj-screen > .cvj-prompt')).toHaveAttribute('aria-hidden', 'true');
    });

    it("shows Claude Code's token counter at the bottom right, unless asked not to", () => {
        const frame = frameAt(SAMPLE, 60_000);
        const { rerender } = render(<Terminal frame={frame} />);
        expect(screen.getByTestId('cvj-tokens')).toHaveTextContent(new RegExp(`^${frame.tokens} tokens$`));
        rerender(<Terminal frame={frame} showTokens={false} />);
        expect(screen.queryByTestId('cvj-tokens')).toBeNull();
    });

    it('gives screen readers the settled transcript as a list', () => {
        const frame = frameAt(SAMPLE, 60_000);
        render(<Terminal frame={frame} />);
        const list = screen.getByRole('list');
        expect(list).toHaveTextContent('You: Add retries to the image import job, with a test');
        expect(
            within(list)
                .getAllByRole('listitem')
                .map((item) => item.textContent),
        ).toContain('Update(src/jobs/importImages.ts)');
    });
});

describe('the hook and the drop-in player', () => {
    it('plays the log on animation frames, typing the prompt first', async () => {
        const { result } = renderHook(() => useTranscriptPlayer(SAMPLE));
        await waitFor(() => expect(result.current.frame.input.length).toBeGreaterThan(3), { timeout: 4000 });
        expect(result.current.status).toBe('playing');
        expect(result.current.meta.title).toBe('Retries for the image import job');
    });

    it('seeks and skips to the end while paused', () => {
        const { result } = renderHook(() => useTranscriptPlayer(SAMPLE, { autoPlay: false }));
        expect(result.current.status).toBe('paused');
        act(() => result.current.skipToEnd());
        expect(result.current.frame.status).toMatchObject({ kind: 'done', seconds: 25 });
        expect(result.current.status).toBe('ended');
        act(() => result.current.seek(0));
        expect(result.current.frame.committedCount).toBe(0);
    });

    it('starts paused on the finished session for a reader who asks for less motion', async () => {
        setReducedMotion(true);
        const source = fromText(SAMPLE);
        render(<TranscriptPlayer source={source} title="~/stepline — claude" />);
        expect(screen.getByRole('button', { name: 'Play the session' })).toBeInTheDocument();
        await waitFor(() => expect(screen.getByTestId('cvj-status')).toHaveTextContent('for 25s'));
    });

    it('starts where startAt says, and restarts from the beginning', () => {
        const { result } = renderHook(() => useTranscriptPlayer(SAMPLE, { autoPlay: false, startAt: 28_000 }));
        expect(result.current.position).toBe(28_000);
        expect(result.current.frame.committedCount).toBeGreaterThan(0);
        act(() => result.current.restart());
        expect(result.current.position).toBe(0);
        // Past the end: the end.
        const past = renderHook(() => useTranscriptPlayer(SAMPLE, { autoPlay: false, startAt: 10_000_000 }));
        expect(past.result.current.position).toBe(past.result.current.duration - 1);
    });

    it('waits for a log that arrives in pieces to reach startAt', async () => {
        const lines = SAMPLE.split('\n');
        const cut = lines.slice(0, 6).join('\n') + '\n';
        const pieces: TranscriptSource = {
            live: false,
            start(sink) {
                sink.write(cut, { history: true });
                const timer = setTimeout(() => {
                    sink.write(SAMPLE.slice(cut.length), { history: true });
                    sink.historyEnd();
                    sink.end();
                }, 20);
                return () => clearTimeout(timer);
            },
        };
        const { result } = renderHook(() => useTranscriptPlayer(pieces, { autoPlay: false, startAt: 28_000 }));
        expect(result.current.duration).toBeLessThan(28_000);
        expect(result.current.position).toBe(0);
        await waitFor(() => expect(result.current.position).toBe(28_000));
    });

    it('seeks from the seek bar in the title bar, and says where it is', () => {
        render(<TranscriptPlayer source={SAMPLE} autoPlay={false} startAt={28_000} showSeekBar />);
        const bar = screen.getByRole('slider', { name: 'Position in the session' });
        expect(bar).toHaveValue('28000');
        expect(bar).toHaveAttribute('aria-valuetext', expect.stringMatching(/^0:28 of 0:\d\d$/));
        expect(bar.closest('.cvj-titlebar')).not.toBeNull();
        act(() => {
            fireEvent.change(bar, { target: { value: '5000' } });
        });
        expect(bar).toHaveValue('5000');
        expect(bar).toHaveAttribute('aria-valuetext', expect.stringMatching(/^0:05 of /));
    });

    it('has no seek bar unless asked', () => {
        render(<TranscriptPlayer source={SAMPLE} autoPlay={false} />);
        expect(screen.queryByRole('slider')).toBeNull();
    });

    it('can be paused and played', async () => {
        render(<TranscriptPlayer source={SAMPLE} labels={{ pause: 'Pause', play: 'Play' }} />);
        act(() => screen.getByRole('button', { name: 'Pause' }).click());
        expect(screen.getByRole('button', { name: 'Play' })).toBeInTheDocument();
    });
});
