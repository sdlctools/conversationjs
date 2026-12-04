#!/usr/bin/env node
/*
  The release, run by .github/workflows/release.yml on every push to main (and by hand: `node scripts/release.mjs
  --dry-run`). The six packages share one version:

  1. Checks that they do, and that their dependencies (and peers) on each other name exactly that version.
  2. Publishes, in dependency order, each package whose version isn't on npm yet. In the workflow that is npm's
     trusted publishing (OIDC, no token), which also attaches provenance.
  3. Once all six are on npm at that version, tags the commit `v<version>` and creates the GitHub release, unless
     the tag already exists.

  A push that doesn't change the version publishes nothing and tags nothing. Each package's `prepublishOnly` builds
  it, in this order, so a package is built after the ones it imports.

  In the workflow, a release it creates is written to the step's outputs (`released=<version>`): release.yml's next
  job then opens the PR that brings main back into development (docs/design/cut-release.md).

  --dry-run: `npm publish --dry-run`, and no tag or release.
*/
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';

/** Dependency order: core first (everything depends on it), export before react (its optional peer). */
export const PACKAGES = ['core', 'export', 'element', 'react', 'server', 'redact'];
const SCOPE = '@conversationjs/';
const REGISTRY = 'https://registry.npmjs.org';
const LISTING_WAIT_MS = 15 * 60_000;

const dryRun = process.argv.includes('--dry-run');
const run = (cmd, args) => execFileSync(cmd, args, { stdio: 'inherit' });
const readManifest = (dir) => JSON.parse(readFileSync(new URL(`../packages/${dir}/package.json`, import.meta.url), 'utf8'));

/** The one version, or an error naming every package and dependency that disagrees. */
export const sharedVersion = (manifests) => {
    const version = manifests[0].version;
    const problems = [];
    for (const m of manifests) {
        if (m.version !== version) problems.push(`${m.name} is ${m.version}, not ${version}`);
        for (const field of ['dependencies', 'peerDependencies', 'devDependencies']) {
            for (const [dep, range] of Object.entries(m[field] ?? {})) {
                if (dep.startsWith(SCOPE) && range !== version) problems.push(`${m.name} ${field} ${dep}: ${range}, not ${version}`);
            }
        }
    }
    if (problems.length) throw new Error(`The packages must share one version:\n  ${problems.join('\n  ')}`);
    return version;
};

/** Whether `name@version` is on npm (published; a staged or never-published version isn't). */
const isPublished = async (name, version) => {
    const res = await fetch(`${REGISTRY}/${name.replace('/', '%2f')}/${version}`, {
        headers: { accept: 'application/json', 'cache-control': 'no-cache' },
    });
    if (res.status === 404) return false;
    if (!res.ok) throw new Error(`${REGISTRY} answered ${res.status} for ${name}@${version}`);
    return true;
};

const main = async () => {
    const manifests = PACKAGES.map(readManifest);
    const version = sharedVersion(manifests);
    console.log(`Version ${version}${dryRun ? ' (dry run)' : ''}`);

    for (const { name } of manifests) {
        if (await isPublished(name, version)) {
            console.log(`${name}@${version}: already on npm`);
            continue;
        }
        console.log(`${name}@${version}: publishing`);
        run('npm', ['publish', '-w', name, ...(dryRun ? ['--dry-run'] : [])]);
    }
    if (dryRun) return;

    // npm lists a new version a minute or two after the upload ("being processed"): wait for all six before tagging.
    let missing = manifests.map((m) => m.name);
    for (const deadline = Date.now() + LISTING_WAIT_MS; ;) {
        const listed = await Promise.all(missing.map((name) => isPublished(name, version)));
        missing = missing.filter((_, i) => !listed[i]);
        if (!missing.length || Date.now() > deadline) break;
        console.log(`Waiting for npm to list ${missing.join(', ')} at ${version}…`);
        await new Promise((resolve) => setTimeout(resolve, 15_000));
    }
    if (missing.length) throw new Error(`Not on npm yet at ${version}: ${missing.join(', ')}. No tag; run the workflow again later.`);

    const tag = `v${version}`;
    const existing = execFileSync('git', ['ls-remote', '--tags', 'origin', `refs/tags/${tag}`], { encoding: 'utf8' });
    if (existing.trim()) {
        console.log(`${tag}: already tagged`);
        return;
    }
    const sha = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    run('gh', ['release', 'create', tag, '--target', sha, '--title', tag, '--generate-notes']);
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `released=${version}\n`);
};

if (import.meta.url === `file://${process.argv[1]}`) {
    main().catch((error) => {
        console.error(error.message);
        process.exit(1);
    });
}
