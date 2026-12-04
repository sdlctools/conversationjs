import type { RedactReply, RedactRequest, RedactResult, WorkerRedactOptions } from './handler';

/*
  redactInWorker(): redactLog in a Web Worker, so a page stays responsive while a large log is redacted. Each call
  has its worker, ended when the result is in or the call is aborted (a page that redacts again on every change
  aborts the run before). Everything stays in the browser.
*/

/** What redactInWorker needs of a worker (a Web Worker fits). */
export interface RedactWorkerLike {
    postMessage(message: RedactRequest): void;
    addEventListener(type: 'message', listener: (e: { data: RedactReply }) => void): void;
    addEventListener(type: 'error', listener: (e: { message?: string }) => void): void;
    terminate(): void;
}

export interface RedactInWorkerOptions {
    signal?: AbortSignal;
    /** How a worker is made (default: this package's module worker). Tests pass an in-process one. */
    createWorker?: () => RedactWorkerLike;
}

const defaultWorker = (): RedactWorkerLike => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' }) as unknown as RedactWorkerLike;
const abortError = () => Object.assign(new Error('The redaction was cancelled'), { name: 'AbortError' });

export const redactInWorker = (
    log: string,
    options: WorkerRedactOptions = {},
    { signal, createWorker = defaultWorker }: RedactInWorkerOptions = {},
): Promise<RedactResult> =>
    new Promise((resolve, reject) => {
        if (signal?.aborted) return reject(abortError());
        const worker = createWorker();
        const finish = () => {
            signal?.removeEventListener('abort', onAbort);
            worker.terminate();
        };
        const onAbort = () => {
            finish();
            reject(abortError());
        };
        signal?.addEventListener('abort', onAbort, { once: true });
        worker.addEventListener('message', ({ data }) => {
            finish();
            if (data.ok) resolve(data.result);
            else reject(new Error(data.message));
        });
        worker.addEventListener('error', (e) => {
            finish();
            reject(new Error(e.message ?? 'The redaction worker failed'));
        });
        worker.postMessage({ log, options: { ...options, keep: options.keep ? [...options.keep] : undefined } });
    });
