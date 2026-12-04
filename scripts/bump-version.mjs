#!/usr/bin/env node
/*
  The six packages' next version (docs/design/cut-release.md), run by .github/workflows/cut-release.yml and by hand:

    node scripts/bump-version.mjs patch            # 0.1.3 → 0.1.4: the six package.json files
    node scripts/bump-version.mjs minor            # 0.1.3 → 0.2.0: and every @conversationjs/<package>@0.1 pin
    node scripts/bump-version.mjs 0.2.0            # an exact version, higher than the current one
    node scripts/bump-version.mjs patch --next     # only print the next version
    node scripts/bump-version.mjs patch --dry-run  # say what would change, change nothing

  It writes the version and the packages' dependencies (and peers) on each other, as text, so the files keep their
  layout. On a new release line (major.minor) it also moves the pins of the old line in every file git tracks, and the
  element's CDN_VERSION. The lockfile is npm's: run `npm install --package-lock-only` after it.
*/
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { PACKAGES, sharedVersion } from './release.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const CDN_FILE = 'packages/element/src/code/index.ts';

/** `0.1` of `0.1.3`. */
export const releaseLine = (version) => version.split('.').slice(0, 2).join('.');

/** The version after `current`: a level (`patch`, `minor`, `major`) or an exact, higher version. */
export const nextVersion = (current, bump) => {
    const parts = SEMVER.exec(current);
    if (!parts) throw new Error(`The current version, ${current}, isn't major.minor.patch.`);
    let [major, minor, patch] = parts.slice(1).map(Number);
    if (bump === 'major') return `${major + 1}.0.0`;
    if (bump === 'minor') return `${major}.${minor + 1}.0`;
    if (bump === 'patch') return `${major}.${minor}.${patch + 1}`;
    const exact = SEMVER.exec(bump ?? '');
    if (!exact) throw new Error(`Bump by patch, minor, major or an exact X.Y.Z (got "${bump}").`);
    const [a, b, c] = exact.slice(1).map(Number);
    if (a < major || (a === major && (b < minor || (b === minor && c <= patch)))) throw new Error(`${bump} isn't higher than ${current}.`);
    return bump;
};

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A package.json's text with the version, and every @conversationjs/* dependency on it, moved from `from` to `to`. */
export const bumpManifest = (text, from, to) =>
    text
        .replace(new RegExp(`("version":\\s*)"${escape(from)}"`), `$1"${to}"`)
        .replace(new RegExp(`("@conversationjs/[a-z-]+":\\s*)"${escape(from)}"`, 'g'), `$1"${to}"`);

/** The pins of release line `line` in a text: `@conversationjs/<package>@0.1`, not `@0.1.3`. */
export const pinPattern = (line) => new RegExp(`(@conversationjs/[a-z-]+@)${escape(line)}(?!\\.?\\d)`, 'g');

/** Every pin of a release line in a text, whatever the line: `@conversationjs/<package>@X.Y` and CDN_VERSION. */
export const pinsIn = (text) => [
    ...[...text.matchAll(/@conversationjs\/[a-z-]+@(\d+\.\d+)(?!\.?\d)/g)].map((m) => m[1]),
    ...[...text.matchAll(/CDN_VERSION = '(\d+\.\d+)'/g)].map((m) => m[1]),
];

/** A text with the old line's pins (and CDN_VERSION) on the new one. */
export const movePins = (text, fromLine, toLine) =>
    text.replace(pinPattern(fromLine), `$1${toLine}`).replace(new RegExp(`CDN_VERSION = '${escape(fromLine)}'`), `CDN_VERSION = '${toLine}'`);

/** The files git tracks, as text, but the lockfile (npm's) and binary files. */
export const trackedTextFiles = () =>
    execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
        .split('\0')
        .filter((path) => path && path !== 'package-lock.json' && !/\.(png|jpe?g|gif|webp|ico|woff2?|ttf|otf|jsonl|pdf)$/i.test(path));

const read = (path) => readFileSync(`${ROOT}/${path}`, 'utf8');

/** The changes a bump makes: the files and their new text. */
export const planBump = (bump) => {
    const manifestPaths = PACKAGES.map((dir) => `packages/${dir}/package.json`);
    const current = sharedVersion(manifestPaths.map((path) => JSON.parse(read(path))));
    const next = nextVersion(current, bump);
    const changes = new Map(manifestPaths.map((path) => [path, bumpManifest(read(path), current, next)]));
    const [fromLine, toLine] = [releaseLine(current), releaseLine(next)];
    if (fromLine !== toLine) {
        for (const path of trackedTextFiles()) {
            const text = changes.get(path) ?? read(path);
            const moved = movePins(text, fromLine, toLine);
            if (moved !== text) changes.set(path, moved);
        }
        if (!changes.get(CDN_FILE)?.includes(`CDN_VERSION = '${toLine}'`)) throw new Error(`${CDN_FILE} has no CDN_VERSION = '${fromLine}' to move.`);
    }
    return { current, next, changes };
};

const main = () => {
    const args = process.argv.slice(2);
    const bump = args.find((arg) => !arg.startsWith('--'));
    const { current, next, changes } = planBump(bump);
    if (args.includes('--next')) return console.log(next);
    console.log(`${current} → ${next}${releaseLine(current) === releaseLine(next) ? '' : `, the release line ${releaseLine(current)} → ${releaseLine(next)}`}`);
    for (const [path, text] of changes) {
        console.log(`  ${path}`);
        if (!args.includes('--dry-run')) writeFileSync(`${ROOT}/${path}`, text);
    }
    if (!args.includes('--dry-run')) console.log('Now: npm install --package-lock-only');
};

if (import.meta.url === `file://${process.argv[1]}`) {
    try {
        main();
    } catch (error) {
        console.error(error.message);
        process.exit(1);
    }
}
