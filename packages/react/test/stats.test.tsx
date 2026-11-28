import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { computeStats, fromText, useConversationStats, useTranscriptPlayer } from '../src/index';

const SAMPLE = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');

describe('conversation stats in React', () => {
    it('gives a whole log’s figures without replaying it', async () => {
        const source = fromText(SAMPLE);
        const { result } = renderHook(() => useConversationStats(source));
        await waitFor(() => expect(result.current.status).toBe('ready'));
        expect(result.current.stats).toMatchObject({ counts: { prompts: 2, requests: 13 }, cost: { usd: computeStats(SAMPLE).cost.usd } });
    });

    it('is idle without a source', () => {
        const { result } = renderHook(() => useConversationStats(null));
        expect(result.current).toMatchObject({ status: 'idle', stats: undefined });
    });

    it('follows the playback: the figures as of the moment on screen, and for the whole log', () => {
        const { result } = renderHook(() => useTranscriptPlayer(SAMPLE, { stats: true, autoPlay: false }));
        expect(result.current.stats!.now.requests).toBe(0);
        expect(result.current.stats!.total.counts.requests).toBe(13);
        act(() => result.current.seek(12_000));
        const midway = result.current.stats!.now;
        expect(midway.requests).toBeGreaterThan(0);
        expect(midway.requests).toBeLessThan(13);
        act(() => result.current.skipToEnd());
        expect(result.current.stats!.now).toMatchObject({ requests: 13, context: result.current.stats!.total.context.current });
    });

    it('has no stats unless asked', () => {
        const { result } = renderHook(() => useTranscriptPlayer(SAMPLE, { autoPlay: false }));
        expect(result.current.stats).toBeUndefined();
    });
});
