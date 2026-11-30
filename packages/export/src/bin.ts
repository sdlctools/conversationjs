#!/usr/bin/env node
import { isMainThread, parentPort, workerData } from 'node:worker_threads';
import { run, workerMain, type Job } from './node/cli';

// The same file is the command and its worker threads.
if (isMainThread) {
    void run(process.argv.slice(2), process, { workerUrl: new URL(import.meta.url) }).then((code) => {
        process.exitCode = code;
    });
} else void workerMain(workerData as Job, parentPort!);
