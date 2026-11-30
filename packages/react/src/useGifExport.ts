import { useCallback, useEffect, useRef, useState } from 'react';
import type { ExportOptions, ExportProgress, GifExport } from '@conversationjs/export';

/*
  useGifExport(): an export's state around `exportGif` from @conversationjs/export (an optional peer dependency,
  loaded only when an export starts): progress, the finished GIF with an object URL to show or download, errors,
  cancelling. Starting a new export cancels the one running; unmounting cancels and frees the URL.
*/

export type GifExportState =
    | { status: 'idle' }
    | { status: 'running'; progress: ExportProgress }
    | { status: 'done'; result: GifExport; /** An object URL for the GIF (revoked on reset, restart or unmount). */ url: string }
    | { status: 'cancelled' }
    | { status: 'error'; error: Error };

export interface GifExportControls {
    state: GifExportState;
    start: (log: string, options?: Omit<ExportOptions, 'signal' | 'onProgress'>) => Promise<void>;
    cancel: () => void;
    reset: () => void;
}

type ExportGif = (log: string, options: ExportOptions) => Promise<GifExport>;

export const useGifExport = (deps: { exportGif?: ExportGif } = {}): GifExportControls => {
    const [state, setState] = useState<GifExportState>({ status: 'idle' });
    const controller = useRef<AbortController | undefined>(undefined);
    const url = useRef<string | undefined>(undefined);
    const exporter = useRef(deps.exportGif);
    exporter.current = deps.exportGif;
    const freeUrl = () => {
        if (url.current) URL.revokeObjectURL(url.current);
        url.current = undefined;
    };

    const start = useCallback(async (log: string, options: Omit<ExportOptions, 'signal' | 'onProgress'> = {}) => {
        controller.current?.abort();
        const ac = new AbortController();
        controller.current = ac;
        freeUrl();
        setState({ status: 'running', progress: { phase: 'loading', done: 0, total: 0, bytes: 0 } });
        try {
            const exportGif = exporter.current ?? (await import('@conversationjs/export')).exportGif;
            const result = await exportGif(log, {
                ...options,
                signal: ac.signal,
                onProgress: (progress) => {
                    if (!ac.signal.aborted) setState({ status: 'running', progress });
                },
            });
            if (ac.signal.aborted) return;
            url.current = URL.createObjectURL(result.blob);
            setState({ status: 'done', result, url: url.current });
        } catch (e) {
            if (controller.current !== ac) return; // a newer export took over
            const error = e instanceof Error ? e : new Error(String(e));
            setState(error.name === 'AbortError' ? { status: 'cancelled' } : { status: 'error', error });
        }
    }, []);

    const cancel = useCallback(() => controller.current?.abort(), []);
    const reset = useCallback(() => {
        controller.current?.abort();
        controller.current = undefined;
        freeUrl();
        setState({ status: 'idle' });
    }, []);
    useEffect(
        () => () => {
            controller.current?.abort();
            freeUrl();
        },
        [],
    );
    return { state, start, cancel, reset };
};
