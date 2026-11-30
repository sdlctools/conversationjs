import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ExportOptions, GifExport } from '@conversationjs/export';
import { useGifExport } from '../src';

const result: GifExport = {
    blob: new Blob(['GIF'], { type: 'image/gif' }),
    bytes: 3,
    frames: 1,
    width: 10,
    height: 10,
    turns: 1,
    animated: 1,
    durationMs: 100,
    missing: [],
};

describe('useGifExport', () => {
    it('goes from idle through progress to a finished GIF with a URL', async () => {
        const exportGif = vi.fn(async (_log: string, o: ExportOptions) => {
            o.onProgress?.({ phase: 'encoding', done: 1, total: 2, bytes: 10 });
            return result;
        });
        const { result: hook } = renderHook(() => useGifExport({ exportGif }));
        expect(hook.current.state.status).toBe('idle');
        await act(() => hook.current.start('log', { turns: 3 }));
        expect(exportGif).toHaveBeenCalledWith('log', expect.objectContaining({ turns: 3 }));
        expect(hook.current.state).toMatchObject({ status: 'done', result });
        expect((hook.current.state as { url: string }).url).toMatch(/^blob:/);
    });

    it('reports errors, and cancelling', async () => {
        const failing = vi.fn(async () => {
            throw new Error('too big');
        });
        const { result: a } = renderHook(() => useGifExport({ exportGif: failing }));
        await act(() => a.current.start('log'));
        expect(a.current.state).toMatchObject({ status: 'error', error: { message: 'too big' } });

        const slow = vi.fn(
            (_log: string, o: ExportOptions) =>
                new Promise<GifExport>((_resolve, reject) =>
                    o.signal!.addEventListener('abort', () => reject(Object.assign(new Error('cancelled'), { name: 'AbortError' }))),
                ),
        );
        const { result: b } = renderHook(() => useGifExport({ exportGif: slow }));
        let running!: Promise<void>;
        act(() => {
            running = b.current.start('log');
        });
        await waitFor(() => expect(b.current.state.status).toBe('running'));
        act(() => b.current.cancel());
        await act(() => running);
        expect(b.current.state.status).toBe('cancelled');
    });
});
