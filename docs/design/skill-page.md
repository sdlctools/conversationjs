# A skill's landing page, from a template (CVJ-64)

A ready-made one-page site for a Claude Code skill: what the skill does, a recorded conversation that uses it playing
in the hero, the `SKILL.md` itself, and how to install it. An external developer publishes theirs from their own
GitHub account in a few minutes, with or without their agent's help.

The user's brief (2026-12-04): "I want to prepare a few ready-to-go landing pages in which the user just need add the
skill and the conversation, and he would be ready for publishing. So we need just create a tiny site which the external
developers could just reuse. … this need to be kind of fast way. We can also add some instructions for agents if it
takes some steps." The first version of the look is the boilerplate's service-agent product page
(`~/projects/react-mui-app-boilerplate-2026`, `src/views/templates/product-page/`, not published): a split hero with
the words on one side and an agent's session replayed in a terminal on the other.

## Decisions (the user's choices, 2026-12-04)

1. **Shipping: a GitHub template repository.** "Use this template" creates the developer's own copy; they add their
   skill, their conversation and a short `page.json`, push, and a bundled workflow deploys it to their GitHub Pages.
   No local tools are needed beyond the redaction step. (Not chosen: an `npx` scaffolder, both, a single HTML file.)
2. **Plain HTML and CSS, no build step.** `<conversation-player>` comes from jsDelivr
   (`@conversationjs/element@0.1/+esm`); the page reads `page.json` and `SKILL.md` at runtime. The look of the example
   is recreated in the template's own CSS, light and dark; nothing is imported from the boilerplate.
3. **A new public repository, `sdlctools/skill-page-template`**, marked as a template. Not a folder in this repo:
   "Use this template" works only for a whole repository.
4. **One design first**, the split hero; more designs once the publishing path is proven.

## What the developer adds

| File                           | What it is                                                                                                         |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| `skill/SKILL.md` (+ its files) | The skill. Its front matter's `name` and `description` are the page's defaults                                     |
| `conversation/session.jsonl`   | A Claude Code session that uses the skill, **already redacted** (`conversationjs-redact`)                          |
| `page.json`                    | The words around them: headline, promises, features, install steps, links, player options. Every field is optional |

The page works with `SKILL.md` and the log alone: the headline is the skill's name, the text its description, and the
install is the [`skills`](https://www.npmjs.com/package/skills) CLI from the page's own repository (see "Install",
below). A skill installed another way sets its own `install` steps.

## The page

1. **Bar:** the skill's name, links to the sections, a "View source" button when `links` has a repository, with the
   GitHub mark when it is on GitHub (on a phone, the mark alone).
2. **Hero:** an eyebrow ("A Claude Code skill"), the headline with an accent-coloured end, the description, the
   install command (`npx skills add <owner>/<repo>`) whole, wrapped, in a copy field, up to three promises with ticks; on the other side the conversation in
   `<conversation-player>` (looping, `theme` following the page's).
3. **What it does:** up to three feature cards from `page.json`; the section is left out without them.
4. **The skill:** `SKILL.md` as a file in a window (the front matter tinted), with Copy and Download.
5. **Install:** numbered steps with copy buttons (`npx skills add <owner>/<repo> -g -a claude-code`, then `claude`),
   the bare command for another agent or one project, how to install it by hand, then "Then ask Claude:" with the
   `try` prompt.
6. **Footer:** the author (`links.authorName`, `links.author`), and "Page made with conversationjs · make yours",
   linking the template. (No closing band: the install section is the page's end.)

Light and dark follow the reader's setting, with a toggle remembered in `localStorage`. Relative URLs throughout, so
it works under a project site's path (`https://<owner>.github.io/<repo>/`) and on a custom domain alike. A missing
file shows a visible setup notice naming it, rather than an empty page.

## Publishing, and the redaction guard

**The repository is public, so the log must be masked before it is committed**; masking it only in the deploy would
leave the raw log in git. So the developer (or their agent) writes the masked copy locally:

```sh
npx --yes -p @conversationjs/redact@0.1 conversationjs-redact <their-log.jsonl> -o conversation/session.jsonl
```

and the workflow guards it: `scripts/check.mjs` runs the redactor again over the committed log and **fails the deploy
if anything would change** (masking is idempotent: a masked value doesn't match a rule again). It also checks that
`page.json` parses and that `SKILL.md` has a `name` and a `description`, and warns (without failing) when the log
shows a home directory, suggesting `--mask`. No change to `@conversationjs/redact` is needed. Tried 2026-12-04: a
planted `sk-ant-…` key fails the check (`anthropic-key 1 match`), the masked copy passes. Since 0.1.3 (CVJ-78) the log is written with
`--viewable-only --drop thinking`, and the check runs the redactor with `--viewable-only`: a raw log also holds the
owner's account ids, the API requests and backups of edited files, and the check fails if any of it is left.

The scripts need Node alone (a `package.json` with `"type": "module"` and no dependencies): `npm run preview` (a
static server, `scripts/serve.mjs`: the page fetches its files, which `file://` forbids), `npm run check`,
`npm run build`.

The workflow (`.github/workflows/pages.yml`, on push to `main`): check, `scripts/build.mjs` copies the site into
`_site` and writes the title and description into `index.html`'s `<head>` (so link previews show them; the page
fills them at runtime too), then the standard upload and deploy actions. The one manual step in GitHub is turning
Pages on (Settings → Pages → Source: GitHub Actions); an agent can do it with
`gh api -X POST repos/<owner>/<repo>/pages -f build_type=workflow`.

## Instructions for agents

`AGENTS.md` (and `CLAUDE.md`, which imports it) tells an agent opened in the repository how to set it up: where the
skill goes, how to find the session (`~/.claude/projects/<the project's path, every character but letters and digits as
->/<session-id>.jsonl`), **asking the user
which session before reading any log**, redacting it and reading the result, filling `page.json` from the skill,
previewing (`npm run preview`), checking, and turning Pages on. The developer's prompt is one line: "Set up
this page for my skill X with the conversation where I used it."

## The example

The template ships a made-up skill (`release-notes`: writes the changelog entry for a release from the commits since
the last tag) and a conversation using it, generated by `scripts/make-skill-example.mjs` in this repo with core's
`scriptToJsonl`, like `fixtures/sample-session.jsonl`. Every name, path and output in it is invented.

## Built (2026-12-04)

The template is public at https://github.com/sdlctools/skill-page-template (marked as a template; the user created it
and turned Pages on), and its example is live at https://sdlctools.github.io/skill-page-template/: the first run of
the workflow passed the check and deployed. Checked in headless Chrome: light, dark, 390 px wide, and with no files
(the setup notice names both); on the live site, the page plays the conversation and the default install command
downloads the same `SKILL.md`.

## Install (2026-12-04, after the first recording)

The first install command was `mkdir -p ~/.claude/skills/<name> && curl -fsSL <page>/skill/SKILL.md -o …`: cut off in
the hero, and hard to read. The user asked for an `npx` command, and chose to show both forms:

- `npx skills add <owner>/<repo>`: the [`skills`](https://www.npmjs.com/package/skills) CLI (Vercel Labs, Node 22.20
  or later) asks which agents and where (this project or all). The hero shows it.
- `npx skills add <owner>/<repo> -g -a claude-code`: Claude Code alone, for every project. Install's first step.
  It still shows a summary and asks before installing (and how: symlink or copy); `-y` would skip that.

From a repository rather than the page's `SKILL.md` address, because the CLI then installs the whole skill folder
(the template's `skill/` is a folder at the repository's root, where the CLI looks), records the commit so
`npx skills update` works, and lists public skills on skills.sh. The page can't know its repository on a custom
domain, so the build writes it: `scripts/build.mjs` adds `repository` (from `GITHUB_REPOSITORY`) to the published
`page.json`; `page.json`'s own `repository` wins; a local preview falls back to the page's `SKILL.md` address. By hand:
copy the `skill/` folder (or save `SKILL.md`) to `~/.claude/skills/<name>/`. The CLI sends anonymous usage data to
skills.sh (`DISABLE_TELEMETRY=1` turns it off); the site's Publish a skill page says so.

## Later

- More designs (a centred hero with the player full width; a docs-style page), chosen in `page.json`.
- A link-preview image: the conversation's first frames as a GIF or PNG, made in the workflow by
  `conversationjs-export`.
- `--home` and `--emails` from CVJ-36: a real session shows the author's home directory in nearly every frame.
- Several skills on one page; a plugin marketplace from the same repository.
