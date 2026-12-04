import { handleRedact, type RedactRequest } from './handler';

// The redaction's Web Worker (a module worker). Built to dist/worker.js, next to dist/index.js.
const scope = self as unknown as { onmessage: ((e: MessageEvent<RedactRequest>) => void) | null; postMessage(message: unknown): void };
scope.onmessage = (e) => scope.postMessage(handleRedact(e.data));
