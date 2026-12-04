# For agents: recipes for coding agents, llms.txt, a skill, AGENTS.md (CVJ-73 to CVJ-75)

The user (2026-12-04): "write one more section: 'For Agents', and there will be instructions for agents what they can
do with this resource. Like depends on what the user asks, then they can set up the player on their web page, publish
their skill, and you tell me what else."

## Decisions (the user's choices, 2026-12-04)

1. **A top-menu page, "For agents"**, at `/for-agents`, pre-rendered like every page, so an agent fetching it gets the
   whole text.
2. **Every task proposed**, each a recipe (when the user asks X: the steps, then how to check):
   a player on a web page; publish a skill; mask a log; a GIF of a session; what a session cost; follow a live session;
   find the session's log.
3. **All three extras:** `/llms.txt` with the page as Markdown (`/for-agents.md`); a conversationjs skill for Claude
   Code; `AGENTS.md` in this repository.
4. **Inside CVJ-65** (the blog's story, not pushed yet): one PR brings the blog, Publish a skill and For agents.

## One source

The recipes are written once, in `examples/react-demo/src/views/blog/articles/app-pages/for-agents.mdx`, as plain
Markdown (no components), so the same text is:

| Where                                  | What                                                                                                                                                 |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/for-agents`                          | the page, in the menu, rendered like an article                                                                                                      |
| `/for-agents.md`                       | the page as Markdown, for agents (title and summary, then the body)                                                                                  |
| `/skills/conversationjs/SKILL.md`      | the conversationjs skill: skill front matter (`name`, `description`: when to use it), then the body                                                  |
| `/llms.txt`                            | the site's entry point for agents (llmstxt.org): what conversationjs is, links to the above, the packages' READMEs and the blog's articles           |
| `/.well-known/agent-skills/index.json` | the skill in the Agent Skills discovery index (schema 0.2.0: name, description, address, sha256), so `npx skills add conversationjs.dev` installs it |

`plugins/agentFiles.ts` emits the four files at build (and serves them in dev), from the article and the blog's
manifest; links are absolute with `VITE_SITE_URL`. A test holds the page to it: the recipes' commands are the
packages' real ones (`npx -p @conversationjs/<package>@0.1 <bin>`), checked by hand on 2026-12-04 against the
published 0.1.2 (`conversationjs-export` on the sample: a 0.6 MB GIF; `computeStats`: $0.19, 2 turns).

## The rules every recipe follows

- Ask before reading any of the user's conversation logs (`~/.claude/projects/`), and read only the one they name.
- Mask a log before anything is published or committed, read the result, never commit the original.
- Pin the packages' major version (`@0.1`).

## The skill's landing page (later, the user's call)

The skill can be published with the skill page template (a new public repository from
`sdlctools/skill-page-template`, with a recorded conversation where Claude uses the skill). Creating that repository
waits on the user.

## AGENTS.md

At the repository's root, for agents working on conversationjs itself: the layout, the checks, the conventions
(branches, PRs into `development`, the user merges), what never to commit. `CLAUDE.md` imports it.

## Built (2026-12-04)

- **CVJ-73, CVJ-74:** the page (in the menu after Publish a skill), `plugins/agentFiles.ts` (the three files, at build
  and in dev), `test/agentFiles.test.ts` (the files, and every `npx` command against its package's `bin` and version).
  In articles, a site path that names a file is a plain link, not a route.
- **CVJ-75:** `AGENTS.md` and `CLAUDE.md` (`@AGENTS.md`) at the repository's root.
- Not done: the skill's own landing page (a repository from the template: the user's call).

## Installing the skill (2026-12-04)

The page's last section installs the skill with `npx --yes skills add conversationjs.dev -g -a claude-code -y` first
(the user's choice: the short form), then by hand (`mkdir && curl`). The [`skills`](https://www.npmjs.com/package/skills)
CLI looks for `/.well-known/agent-skills/index.json` on the site, so `agentFiles.ts` writes it, with the skill's
address relative to the index (any base) and the sha256 of the `SKILL.md` it serves (the CLI checks it). `-y` because
an agent's shell can't answer the CLI's questions. GitHub Pages' upload (`upload-pages-artifact@v5`) leaves out
dot-folders unless `include-hidden-files: true`, which `pages.yml` sets.
