# Working on conversationjs: instructions for coding agents

This file is for agents changing this repository. An agent **using** conversationjs for its user (a player on a page,
a skill's landing page, a GIF, a masked log) reads [For agents](https://conversationjs.dev/for-agents) instead.

Read [`ARCHITECTURE.md`](ARCHITECTURE.md) first (how the packages fit), then [`docs/DESIGN.md`](docs/DESIGN.md) and the
design of the part you touch in [`docs/design/`](docs/design/).

## The repository

| Where                   | What                                                                                                                                                                     |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `packages/core`         | `@conversationjs/core`: the parser, the player, stats, sources. No dependencies                                                                                          |
| `packages/react`        | `@conversationjs/react`: hooks, `<Terminal>`, `<TranscriptPlayer>`                                                                                                       |
| `packages/element`      | `@conversationjs/element`: `<conversation-player>`, and the code generators (`/code`)                                                                                    |
| `packages/export`       | `@conversationjs/export`: a session as a GIF, browser and CLI                                                                                                            |
| `packages/server`       | `@conversationjs/server`: sessions served live (Node), the Vite plugin, the `conversationjs` CLI                                                                         |
| `packages/redact`       | `@conversationjs/redact`: secrets masked, library and CLI                                                                                                                |
| `examples/react-demo`   | The site, conversationjs.dev: the player, Export GIF, Redact, Get the code, the blog (MDX), Publish a skill, For agents. Its own [README](examples/react-demo/README.md) |
| `fixtures/`, `scripts/` | A made-up session in Claude Code's exact format (`npm run fixture`), a live-session simulator, the skill template's example                                              |
| `docs/`                 | `DESIGN.md`, `design/` (one document per feature), `how-to/` (the README's tasks, step by step), `guides/arabic.md`                                                      |

## Commands

Node 24 or later (`.nvmrc`). At the root:

```sh
npm install
npm run build              # the packages, in dependency order (core, export, element, react, server, redact)
npm run typecheck          # every package and the site
npm test                   # vitest: Node for core and server, jsdom for react, element, export and the site
npm run check:packages     # build, publint, are-the-types-wrong
npm run dev                # the site on http://127.0.0.1:5180, against the packages' sources
npm run build:static && npm run check:static-build && npm run check:blog-build   # the site as deployed
```

CI (`.github/workflows/ci.yml`) runs all of these on Node 24 and 26. **Read a check by its exit code**: vitest can
print "passed" and still exit 1.

## Conventions

- **Branches:** `feature/CVJ-<n>-<slug>` from `development`, a pull request into `development`. A release is cut by
  Actions → **Cut release**: a `release/v<version>` branch from `development` with the version bump, and a draft pull
  request into `main`; after the release, a pull request brings `main` back into `development`
  ([`docs/design/cut-release.md`](docs/design/cut-release.md)). The maintainers merge; don't merge or push to `main` or `development`.
- **Commits:** one logical change each, its subject starting with its issue (`CVJ-<n>: …`), its body saying why.
- **A merge into `main` releases:** the site redeploys (`pages.yml`); npm publishes (`release.yml`) only when the six
  packages' version changed, all six together (`docs/DESIGN.md`, "Publishing").
- **Design before code** for anything new: a document in `docs/design/` with the decisions and their reasons.
- **Style:** Prettier (`.prettierrc.json`: 4 spaces, single quotes, 160 columns), except the workflows (2 spaces).
  Strict TypeScript with `noUncheckedIndexedAccess`.
- **Tests beside the change**, and accessibility checked with axe in the UI tests.
- **Docs follow the code:** the package's README, `ARCHITECTURE.md`, the feature's design document.

## Never

- **Commit a real conversation log.** Logs hold code, paths, pasted text and secrets. Tests and examples use made-up
  sessions (`scriptToJsonl` in core, `scripts/make-fixture.mjs`). `examples/private/` is ignored for this reason:
  never add anything from it.
- **Read the user's own sessions** (`~/.claude/projects/`) without their consent; the server and the Vite plugin stay
  off until opted in (`npm run dev:sessions`). For a live session without real ones: `scripts/simulate-session.mjs`.
- **Render browser-only code in a page the static build renders:** no `window`, `localStorage` or `matchMedia` during
  render, and every `useSyncExternalStore` with a server snapshot, or `npm run build:static` fails.

## Writing for the site

Blog articles and the site's MDX pages are files under `examples/react-demo/src/views/blog/articles/`; how to write
one is in `writing-an-article/agent-guide.mdx` there. The For agents page (`app-pages/for-agents.mdx`) is also the
source of `/for-agents.md`, the conversationjs skill, its index (`/.well-known/agent-skills/index.json`) and
`/llms.txt` (`plugins/agentFiles.ts`): keep its commands to the packages' real ones (a test checks them).
