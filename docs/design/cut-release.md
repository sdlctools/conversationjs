# Cut release: the release branch, the bump and the draft PR (CVJ-91)

Status: **agreed** (2026-12-05), building.

## What it is

Until now a release was made by hand: a branch bumping the six packages' version, a PR into `development`, then a
release PR `development` → `main`, whose merge runs `release.yml` (publish, tag, GitHub release) and `pages.yml` (the
site). The user asked for a **Cut release** action, after the chess app's (`chessapp-analyze-v1`'s `cut-release.yml`),
adapted to npm packages.

## Decisions (the user, 2026-12-05)

1. **A release branch into `main`**, as in the chess app: the action branches `release/v<next>` from `development`,
   commits the bump, and opens a **draft** PR into `main`. Fixes found while checking the release go into that branch
   by PR. Merging the PR releases. Then **a PR `main` → `development`** brings the bump back (the back-merge), opened
   by `release.yml` once the release is out. Without it, `development` would keep the old version and the next release
   PR would conflict in the six `package.json` files.
2. **Patch by default**; minor and major on demand.
3. **A new release line rewrites the pins.** The docs and the code pin the packages' release line
   (`@conversationjs/redact@0.1`, the element's `CDN_VERSION = '0.1'` for jsDelivr). A minor or major bump moves every
   one of them; a test fails if a pin is left on another line.

## How

- **`scripts/bump-version.mjs <patch|minor|major|X.Y.Z>`**, the one implementation, run by the action and runnable by
  hand. It reads the shared version (`sharedVersion` from `scripts/release.mjs`: all six agree, and their dependencies
  and peers on each other name it exactly), computes the next, and writes it into the six `package.json` files, as
  text, so their layout stays, and the same lines of `package-lock.json`. On a new release line it rewrites
  `@conversationjs/<package>@<old line>` in every file git tracks, and `CDN_VERSION`. `--next` only prints the next version; `--dry-run` says what it would change. Not
  `npm install --package-lock-only`: npm 11.19 rewrites the whole lockfile in its own indentation (9,000 lines for an
  11-line bump), and `npm ci` doesn't notice a lockfile whose workspace versions are behind, so a test holds the
  lockfile to the manifests instead.
- **The version comes from `package.json` on `development`**, not from the tags: the packages are what is published,
  and `release.mjs` already holds them to one version. The action refuses a version whose branch or tag exists.
- **`.github/workflows/cut-release.yml`**, started by hand (Actions → Cut release): the bump level, then the branch,
  the bump, one commit (`Release <version>: the version`), a push and the draft PR, with a summary.
- **CI on the draft PR.** A PR opened with the workflow's own token starts no workflows (GitHub's rule against
  loops), so CI also runs on `ready_for_review`: marking the draft ready runs the checks. A fix PR into the release
  branch runs them as any PR does.
- **The back-merge.** `release.mjs` says which version it released (`released=<version>` in the step's outputs);
  `release.yml`'s second job then opens the PR `main` → `development` (unless `development` already has `main`, or the
  PR is open) and deletes `release/v<version>` once `main` holds it. The PR says to merge it with a merge commit: a
  squash would leave `main`'s commits out of `development`'s history and bring the conflicts back.
- **The repository setting** "Allow GitHub Actions to create and approve pull requests" is on (checked 2026-12-05);
  the action needs it for both PRs.

## Not now

- **Changelogs** (Changesets, or notes written into the release PR): the GitHub release keeps its generated notes.
- **Running the checks inside the cut** before the PR: CI runs them when the draft is marked ready, on both Node lines.
