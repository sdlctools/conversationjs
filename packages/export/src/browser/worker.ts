import { createHandler, type WorkerRequest } from './handler';

// The browser export's Web Worker (a module worker). Built to dist/worker.js, next to dist/index.js.
const scope = self as unknown as { onmessage: ((e: MessageEvent<WorkerRequest>) => void) | null; postMessage(m: unknown, t?: Transferable[]): void };
const handle = createHandler((reply, transfer) => scope.postMessage(reply, transfer ?? []));
scope.onmessage = (e) => void handle(e.data);
