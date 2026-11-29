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
import { scriptToLogs } from '../packages/core/dist/index.js';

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
                {
                    agent: 'Find the tests that cover the import job',
                    type: 'Explore',
                    after: 2,
                    steps: [
                        { tool: 'Glob', input: { pattern: 'src/**/*.test.ts' }, detail: { numFiles: 14 }, after: 2 },
                        {
                            tool: 'Grep',
                            input: { pattern: 'importImages', path: '/work/stepline/src' },
                            detail: { mode: 'files_with_matches', numFiles: 2 },
                            after: 2,
                        },
                        { tool: 'Read', input: { file_path: '/work/stepline/src/jobs/importImages.test.ts' }, lines: 31, after: 2 },
                        { tool: 'Read', input: { file_path: '/work/stepline/src/jobs/fixtures.ts' }, lines: 18, after: 2 },
                        { say: 'One test file covers the job; it has no retry case yet.', after: 2 },
                    ],
                    result: 'src/jobs/importImages.test.ts covers the job; no retry case yet.',
                },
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
    const logs = scriptToLogs({ ...script, sessionId: id, start: Date.now() });
    writeFileSync(path, '');
    // Every record, into its own log (the session's, or a sub-agent's beside it), in the order of its time.
    const writes = [
        ...logs.main.map((record) => ({ record, path })),
        ...logs.agents.flatMap((agent) => {
            const dir = join(project, id, 'subagents');
            return agent.records.map((record, index) => ({
                record,
                path: join(dir, `agent-${agent.id}.jsonl`),
                // Claude Code writes an agent's .meta.json (its call, its description) when it starts.
                meta:
                    index === 0
                        ? {
                              dir,
                              file: join(dir, `agent-${agent.id}.meta.json`),
                              body: { toolUseId: agent.toolUseId, description: agent.description, agentType: agent.agentType },
                          }
                        : undefined,
            }));
        }),
    ]
        .map((write, order) => ({ ...write, order, ts: write.record.timestamp ? Date.parse(write.record.timestamp) : undefined }))
        .sort((a, b) => (a.ts ?? 0) - (b.ts ?? 0) || a.order - b.order);
    console.log(`writing ${path} (${logs.main.length} records, ${logs.agents.length} sub-agent(s), speed ×${speed})`);
    let previous;
    for (const write of writes) {
        if (previous !== undefined && write.ts !== undefined) await sleep(Math.max(0, write.ts - previous) / speed);
        if (write.ts !== undefined) previous = write.ts;
        if (write.meta) {
            mkdirSync(write.meta.dir, { recursive: true });
            writeFileSync(write.meta.file, JSON.stringify(write.meta.body));
        }
        // Claude Code appends a line at a time; now and then a line arrives in two writes.
        const line = `${JSON.stringify(write.record)}\n`;
        if (line.length > 400 && Math.random() < 0.3) {
            appendFileSync(write.path, line.slice(0, 200));
            await sleep(30);
            appendFileSync(write.path, line.slice(200));
        } else appendFileSync(write.path, line);
    }
    console.log(`finished ${id}`);
    if (loop) await sleep(5000);
} while (loop);
