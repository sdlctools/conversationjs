import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { bumpManifest, movePins, nextVersion, pinsIn, planBump, releaseLine, trackedTextFiles } from '../bump-version.mjs';
import { PACKAGES, sharedVersion } from '../release.mjs';

/*
  The release's version bump (docs/design/cut-release.md). The pins in these tests are built from parts, so a new
  release line, which moves every pin in the repository, doesn't move these too.
*/

const ROOT = resolve(__dirname, '../..');
const pin = (pkg: string, line: string) => `@conversationjs/${pkg}@${line}`;
const current = sharedVersion(PACKAGES.map((dir: string) => JSON.parse(readFileSync(`${ROOT}/packages/${dir}/package.json`, 'utf8'))));

describe('the version bump', () => {
    it('computes the next version by level, or takes an exact, higher one', () => {
        expect(nextVersion('0.1.3', 'patch')).toBe('0.1.4');
        expect(nextVersion('0.1.3', 'minor')).toBe('0.2.0');
        expect(nextVersion('0.1.3', 'major')).toBe('1.0.0');
        expect(nextVersion('0.1.3', '0.3.0')).toBe('0.3.0');
        expect(() => nextVersion('0.1.3', '0.1.3')).toThrow(/isn't higher/);
        expect(() => nextVersion('0.1.3', '0.1.2')).toThrow(/isn't higher/);
        expect(() => nextVersion('0.1.3', 'next')).toThrow(/patch, minor, major/);
        expect(releaseLine('0.12.3')).toBe('0.12');
    });

    it('moves a manifest’s version and its dependencies on the others, and nothing else', () => {
        const text = `{\n    "name": "@conversationjs/react",\n    "version": "0.1.3",\n    "dependencies": {\n        "@conversationjs/core": "0.1.3",\n        "other": "0.1.3"\n    },\n    "peerDependencies": {\n        "react": ">=18",\n        "@conversationjs/export": "0.1.3"\n    }\n}\n`;
        const bumped = bumpManifest(text, '0.1.3', '0.1.4');
        expect(JSON.parse(bumped)).toEqual({
            name: '@conversationjs/react',
            version: '0.1.4',
            dependencies: { '@conversationjs/core': '0.1.4', other: '0.1.3' },
            peerDependencies: { react: '>=18', '@conversationjs/export': '0.1.4' },
        });
        expect(bumped.split('\n').length).toBe(text.split('\n').length);
    });

    it('moves the pins of a release line, not exact versions, nor another line', () => {
        const text = [
            `npx -p ${pin('redact', '0.1')} conversationjs-redact`,
            `src="https://cdn.jsdelivr.net/npm/${pin('element', '0.1')}/+esm"`,
            `pinned: \`${pin('core', '0.1')}\`.`,
            `exact: ${pin('core', '0.1')}.3, ${pin('core', '0.10')}`,
            `export const CDN_VERSION = '0.1';`,
        ].join('\n');
        const moved = movePins(text, '0.1', '0.2');
        expect(moved).toContain(`npx -p ${pin('redact', '0.2')} conversationjs-redact`);
        expect(moved).toContain(`${pin('element', '0.2')}/+esm`);
        expect(moved).toContain(`\`${pin('core', '0.2')}\`.`);
        expect(moved).toContain(`exact: ${pin('core', '0.1')}.3, ${pin('core', '0.10')}`);
        expect(moved).toContain(`CDN_VERSION = '0.2'`);
        expect(pinsIn(moved).filter((line) => line === '0.1')).toEqual([]);
    });

    it('plans a patch on the six manifests alone, all on the next version', () => {
        const { next, changes } = planBump('patch');
        expect(next).toBe(nextVersion(current, 'patch'));
        expect([...changes.keys()].sort()).toEqual(PACKAGES.map((dir: string) => `packages/${dir}/package.json`).sort());
        expect(sharedVersion([...changes.values()].map((text) => JSON.parse(text)))).toBe(next);
    });

    it('plans a minor with every pin of the old line moved to the new one', () => {
        const { next, changes } = planBump('minor');
        expect(changes.size).toBeGreaterThan(PACKAGES.length);
        for (const [path, text] of changes)
            expect(
                pinsIn(text).filter((line) => line !== releaseLine(next)),
                path,
            ).toEqual([]);
        expect(changes.get('packages/element/src/code/index.ts')).toContain(`CDN_VERSION = '${releaseLine(next)}'`);
    });

    it('finds every pin in the repository on the current release line', () => {
        const stray = trackedTextFiles().flatMap((path: string) =>
            pinsIn(readFileSync(`${ROOT}/${path}`, 'utf8'))
                .filter((line) => line !== releaseLine(current))
                .map((line) => `${path}: @${line}`),
        );
        expect(stray).toEqual([]);
    });
});
