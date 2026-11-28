// Writes fixtures/sample-session.jsonl: a made-up Claude Code session in the
// exact record format Claude Code logs, built with the library's own
// `scriptToJsonl`. Every name, path and output in it is invented.
//   npm run build && npm run fixture
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scriptToJsonl } from '../packages/core/dist/index.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const cwd = '/work/stepline';
const job = `${cwd}/src/jobs/importImages.ts`;
const test = `${cwd}/src/jobs/importImages.test.ts`;

const jsonl = scriptToJsonl({
    cwd,
    title: 'Retries for the image import job',
    model: 'claude-sonnet-5-5',
    gitBranch: 'feature/import-retries',
    start: '2026-11-20T09:12:00Z',
    turns: [
        {
            prompt: 'Add retries to the image import job, with a test',
            tokens: 2400,
            steps: [
                { say: "I'll read the job first.", after: 3 },
                { tool: 'Read', input: { file_path: job }, result: '…', lines: 48, after: 2 },
                { tool: 'Grep', input: { pattern: 'retries', path: `${cwd}/src` }, detail: { mode: 'content', numFiles: 2, numLines: 3 }, after: 2 },
                {
                    tool: 'Edit',
                    input: {
                        file_path: job,
                        old_string: "  { id: 'import-product-images' },",
                        new_string: "  { id: 'import-product-images', retries: 4,\n    backoff: 'exponential' },",
                    },
                    line: 12,
                    after: 4,
                },
                {
                    tool: 'Write',
                    input: {
                        file_path: test,
                        content: [
                            "import { describe, expect, it } from 'vitest';",
                            "import { importImages } from './importImages';",
                            '',
                            "describe('importImages', () => {",
                            "  it('retries a failed resize', async () => {",
                            '    const run = await importImages.test({ failResize: 3 });',
                            "    expect(run.status).toBe('completed');",
                            '    expect(run.attempts).toBe(4);',
                            '  });',
                            '});',
                        ].join('\n'),
                    },
                    after: 5,
                },
                {
                    tool: 'Bash',
                    input: { command: 'npx stepline test import-product-images', description: 'Run the job tests' },
                    result: ' ✓ retries a failed resize (3 tries)\n ✓ resizes every image\n ✓ skips images already imported\n ✓ records each step\n\n Test Files  1 passed (1)\n      Tests  4 passed (4)\n   Duration  1.21s',
                    after: 3,
                    took: 6,
                },
                {
                    say: 'Done. Each step of **import-product-images** now retries up to 4 times with exponential backoff, and the new test fails the first three resizes to prove it.\n\n- `src/jobs/importImages.ts`: `retries: 4`, `backoff: \'exponential\'`\n- `src/jobs/importImages.test.ts`: the new test',
                    after: 4,
                },
            ],
        },
        {
            prompt: 'Nice. Make the retry count configurable from the environment',
            after: 25,
            tokens: 1800,
            steps: [
                {
                    tool: 'TodoWrite',
                    input: {
                        todos: [
                            { content: 'Read the config module', status: 'in_progress' },
                            { content: 'Add IMPORT_RETRIES with a default of 4', status: 'pending' },
                            { content: 'Run the tests', status: 'pending' },
                        ],
                    },
                    after: 3,
                },
                { tool: 'Read', input: { file_path: `${cwd}/src/config.ts` }, lines: 22, after: 2 },
                {
                    tool: 'Edit',
                    input: {
                        file_path: `${cwd}/src/config.ts`,
                        old_string: 'export const config = {',
                        new_string: 'export const config = {\n  importRetries: Number(process.env.IMPORT_RETRIES ?? 4),',
                    },
                    line: 3,
                    after: 3,
                },
                {
                    tool: 'Edit',
                    input: { file_path: job, old_string: '  retries: 4,', new_string: '  retries: config.importRetries,' },
                    line: 12,
                    after: 2,
                },
                {
                    tool: 'Bash',
                    input: { command: 'npx stepline test import-product-images' },
                    result: ' ✓ 4 passed (1.18s)',
                    after: 2,
                    took: 5,
                },
                { say: 'The job now reads `IMPORT_RETRIES` (default **4**), and the tests still pass.', after: 3 },
            ],
        },
    ],
});

for (const target of ['fixtures/sample-session.jsonl', 'examples/react-demo/public/sample-session.jsonl']) {
    const path = resolve(root, target);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, jsonl);
    console.log(`wrote ${target} (${jsonl.split('\n').length - 1} records)`);
}
