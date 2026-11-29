// Writes a made-up Claude Code session into a projects folder line by line, with the pauses a real
// session has: a stand-in for ~/.claude/projects, to watch live streaming without anyone's real
// sessions.
//
//   npm run build -w @conversationjs/core
//   node scripts/simulate-session.mjs --dir /tmp/cvj-projects [--speed 1] [--loop]
//   CONVERSATIONJS_PROJECTS_DIR=/tmp/cvj-projects npm run dev:sessions
//
// It writes the bundled sample (fixtures/sample-session.jsonl's script) as session "simulated-1"
// in project "-work-stepline", pausing between records as their timestamps say (divided by --speed).
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scriptToRecords } from '../packages/core/dist/index.js';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
    const index = args.indexOf(`--${name}`);
    return index === -1 ? fallback : args[index + 1];
};
const dir = flag('dir', '/tmp/cvj-projects');
const speed = Number(flag('speed', '1')) || 1;
const loop = args.includes('--loop');
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const script = {
    cwd: '/work/stepline',
    title: 'Retries for the image import job (simulated, live)',
    turns: [
        {
            prompt: 'Add retries to the image import job, with a test',
            steps: [
                { say: "I'll read the job first.", after: 3 },
                { tool: 'Read', input: { file_path: '/work/stepline/src/jobs/importImages.ts' }, lines: 48, after: 2 },
                {
                    tool: 'Edit',
                    input: {
                        file_path: '/work/stepline/src/jobs/importImages.ts',
                        old_string: "  { id: 'import-product-images' },",
                        new_string: "  { id: 'import-product-images', retries: 4 },",
                    },
                    line: 12,
                    after: 4,
                },
                {
                    tool: 'Bash',
                    input: { command: 'npx stepline test import-product-images' },
                    result: ' ✓ retries a failed resize (3 tries)\n ✓ resizes every image\n ✓ 4 passed (1.2s)',
                    after: 3,
                    took: 6,
                },
                { say: 'Done: each step retries up to **4** times, and the new test proves it.', after: 3 },
            ],
        },
        {
            prompt: 'Make the retry count configurable',
            after: 12,
            steps: [
                { tool: 'Read', input: { file_path: '/work/stepline/src/config.ts' }, lines: 22, after: 2 },
                {
                    tool: 'Edit',
                    input: {
                        file_path: '/work/stepline/src/config.ts',
                        old_string: 'export const config = {',
                        new_string: 'export const config = {\n  importRetries: Number(process.env.IMPORT_RETRIES ?? 4),',
                    },
                    line: 3,
                    after: 3,
                },
                { say: 'The job now reads `IMPORT_RETRIES` (default 4).', after: 3 },
            ],
        },
    ],
};

let round = 0;
do {
    round += 1;
    const id = `simulated-${round}`;
    const project = join(dir, '-work-stepline');
    mkdirSync(project, { recursive: true });
    const path = join(project, `${id}.jsonl`);
    // Stamped from now, so the server sees a session written in real time.
    const records = scriptToRecords({ ...script, sessionId: id, start: Date.now() });
    writeFileSync(path, '');
    console.log(`writing ${path} (${records.length} records, speed ×${speed})`);
    let previous;
    for (const record of records) {
        const ts = record.timestamp ? Date.parse(record.timestamp) : undefined;
        if (previous !== undefined && ts !== undefined) await sleep(Math.max(0, ts - previous) / speed);
        if (ts !== undefined) previous = ts;
        // Claude Code appends a line at a time; now and then a line arrives in two writes.
        const line = `${JSON.stringify(record)}\n`;
        if (line.length > 400 && Math.random() < 0.3) {
            appendFileSync(path, line.slice(0, 200));
            await sleep(30);
            appendFileSync(path, line.slice(200));
        } else appendFileSync(path, line);
    }
    console.log(`finished ${id}`);
    if (loop) await sleep(5000);
} while (loop);
