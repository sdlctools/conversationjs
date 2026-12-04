import { describe, expect, it } from 'vitest';
import { handleRedact, type RedactReply, type RedactRequest } from '../src/browser/handler';
import { redactInWorker, type RedactWorkerLike } from '../src/browser/redactInWorker';

const KEY = 'ghp_' + 'aZ3kQ9mX2pL7vB4nR8tY1cW6hJ5sD0fG1234';
const LOG = JSON.stringify({ type: 'user', uuid: 'u1', message: { role: 'user', content: `key ${KEY}, mail ann@example.com` } }) + '\n';

/** A worker that runs the handler in-process, after a tick, as a real one answers later. */
const fakeWorker = (log: { terminated: number }) => (): RedactWorkerLike => {
    const listeners: ((e: { data: RedactReply }) => void)[] = [];
    return {
        postMessage: (message: RedactRequest) => {
            const cloned = structuredClone(message);
            setTimeout(() => listeners.forEach((listener) => listener({ data: handleRedact(cloned) })), 0);
        },
        addEventListener: (type: string, listener: unknown) => {
            if (type === 'message') listeners.push(listener as (e: { data: RedactReply }) => void);
        },
        terminate: () => {
            log.terminated += 1;
        },
    };
};

describe('redactInWorker', () => {
    it('redacts in the worker, with findings, and ends it', async () => {
        const log = { terminated: 0 };
        const result = await redactInWorker(LOG, { emails: true, findings: true }, { createWorker: fakeWorker(log) });
        expect(result.log).toContain('[redacted: github-token 1]');
        expect(result.log).toContain('[redacted: email 1]');
        expect(result.findings.map((finding) => finding.rule)).toEqual(['github-token', 'email']);
        expect(log.terminated).toBe(1);
    });

    it('takes rules by id and values to keep', async () => {
        const result = await redactInWorker(LOG, { rules: [], emails: true, keep: ['ann@example.com'] }, { createWorker: fakeWorker({ terminated: 0 }) });
        expect(result.log).toBe(LOG);
    });

    it('rejects when aborted, and ends the worker', async () => {
        const log = { terminated: 0 };
        const controller = new AbortController();
        const run = redactInWorker(LOG, {}, { signal: controller.signal, createWorker: fakeWorker(log) });
        controller.abort();
        await expect(run).rejects.toMatchObject({ name: 'AbortError' });
        expect(log.terminated).toBe(1);
    });

    it('rejects with what went wrong', async () => {
        await expect(redactInWorker(LOG, { masks: ['('] }, { createWorker: fakeWorker({ terminated: 0 }) })).rejects.toThrow(/Invalid regular expression/);
    });
});
