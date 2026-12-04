// Writes the skill page template's example conversation (CVJ-64, docs/design/skill-page.md): a made-up Claude Code
// session that uses the template's example skill, `release-notes`, in the exact record format Claude Code logs,
// built with the library's own `scriptToJsonl`. Every name, path and output in it is invented. It is written to the
// site too (examples/react-demo/public/skill-example.jsonl), where the Publish a skill page plays it (CVJ-71). It goes
// through the redactor with --viewable-only, as a published log should (CVJ-78): the template's check expects that.
//   npm run build && node scripts/make-skill-example.mjs [<template-repo>/conversation/session.jsonl]
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scriptToJsonl } from '../packages/core/dist/index.js';
import { redactLog } from '../packages/redact/dist/index.js';

const site = fileURLToPath(new URL('../examples/react-demo/public/skill-example.jsonl', import.meta.url));
const targets = [site, ...process.argv.slice(2)];

const cwd = '/work/lumen';
const changelog = `${cwd}/CHANGELOG.md`;

const script = scriptToJsonl({
    cwd,
    title: 'Release notes for 2.4.0',
    model: 'claude-sonnet-5-5',
    gitBranch: 'main',
    start: '2026-11-24T16:05:00Z',
    turns: [
        {
            prompt: 'Write the release notes for 2.4.0',
            tokens: 2600,
            steps: [
                { tool: 'Skill', input: { skill: 'release-notes' }, result: 'Launching skill: release-notes', after: 2 },
                { say: "I'll find the last release and read the commits since.", after: 2 },
                {
                    tool: 'Bash',
                    input: { command: 'git describe --tags --abbrev=0', description: 'Find the last release tag' },
                    result: 'v2.3.1',
                    after: 2,
                    took: 1,
                },
                {
                    tool: 'Bash',
                    input: { command: 'git log v2.3.1..HEAD --no-merges --format="%h %s"', description: 'List the commits since v2.3.1' },
                    result: [
                        'a41c9e2 feat(search): filter results by date range',
                        '9d03b7f feat(export): CSV export of saved searches',
                        '77e1a05 fix(search): empty query no longer returns every record',
                        '5be2c10 fix(auth): keep the session after a password change',
                        '3f9a6d1 perf(index): build the index in batches of 500',
                        'c2d8e44 chore(deps): bump vitest to 4.1',
                        '1a7f0b9 docs: the export guide',
                    ].join('\n'),
                    after: 2,
                    took: 1,
                },
                { tool: 'Read', input: { file_path: changelog }, result: '…', lines: 86, after: 2 },
                {
                    say: "Seven commits since **v2.3.1**: two features, two fixes, one performance change. I'll leave out the dependency bump and the docs commit, as your changelog does.",
                    after: 3,
                },
                {
                    tool: 'Edit',
                    input: {
                        file_path: changelog,
                        old_string: '# Changelog\n',
                        new_string: [
                            '# Changelog',
                            '',
                            '## 2.4.0 — 2026-11-24',
                            '',
                            '### Added',
                            '- Search results can be filtered by a date range.',
                            '- Saved searches can be exported as CSV.',
                            '',
                            '### Fixed',
                            '- An empty search no longer returns every record.',
                            '- Changing your password no longer signs you out.',
                            '',
                            '### Faster',
                            '- The search index is built in batches of 500, about 3× faster on large projects.',
                            '',
                        ].join('\n'),
                    },
                    line: 1,
                    after: 5,
                },
                {
                    say: 'Added **2.4.0** to `CHANGELOG.md`:\n\n- **Added:** date-range filters, CSV export of saved searches\n- **Fixed:** empty searches, sign-out after a password change\n- **Faster:** index builds in batches\n\nNothing was committed: read it, then commit with the release.',
                    after: 3,
                },
            ],
        },
        {
            prompt: 'Mention the export guide under Added',
            after: 20,
            tokens: 600,
            steps: [
                {
                    tool: 'Edit',
                    input: {
                        file_path: changelog,
                        old_string: '- Saved searches can be exported as CSV.',
                        new_string: '- Saved searches can be exported as CSV ([the export guide](docs/export.md)).',
                    },
                    line: 8,
                    after: 3,
                },
                { say: 'Done: the CSV line now links the export guide.', after: 2 },
            ],
        },
    ],
});
const jsonl = redactLog(script, { viewableOnly: true }).log;

for (const target of targets) {
    const path = resolve(target);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, jsonl);
    console.log(`wrote ${path} (${jsonl.split('\n').length - 1} records)`);
}
