# A blog on conversationjs.dev, and the "Publish a skill" page (CVJ-65)

The site (the example app, `examples/react-demo`, live at https://conversationjs.dev) gets the boilerplate's blog:
articles written as MDX files, listed by folder, each on its own page. Its first page is **Publish a skill**, in the
top menu: how to publish a Claude Code skill with a recorded conversation using the skill page template (CVJ-64,
https://github.com/sdlctools/skill-page-template).

The user's words (2026-12-04): "Create a new page on our top menu … And there would be instructions on how to do it.
But before that, I guess we need to install some Markdown renderer because I want to provide all the instructions in
MDX format. Check same reference site for blog feature." The reference is the boilerplate
(`~/projects/react-mui-app-boilerplate-2026`: `src/views/blog/`, `plugins/blogArticles.ts`,
`src/lib/articleFrontmatter.ts`, its rules `.claude/rules/blog.md` and `static-pages.md`), seen at
`http://localhost:5173/blog/getting-started/first-steps`.

## Decisions (the user's choices, 2026-12-04)

1. **The menu item is "Publish a skill"**, an action like "Export GIF" and "Get the code".
2. **The full blog, ported** (not a single MDX page, nor a small docs section).
3. **Path routes and pre-rendered pages.** react-router, `/blog/<path>`; the build writes an `index.html` per page
   with its title, description and share image, so link previews and search engines see each article. The views
   move from hashes to paths (`/export`, `/code`); the old `#export`, `#code`, `#react` redirect.
4. **MUI, with the boilerplate's components ported** (not a plain-CSS rebuild).
5. **English now, the format ready for translations:** the same file layout (`<path>.mdx`, later `<path>.he.mdx`
   beside it) and frontmatter rules; no i18n library yet. A translation file fails the build until a language ships,
   as in the boilerplate.
6. **A "Blog" link too**: first a menu item beside "Publish a skill"; then (the user, 2026-12-04) moved to the top
   right corner, left of the light/dark switch, apart from the menu's actions.
7. **The GIF export article is published with this story** (`docs/articles/gif-export.md`, until now a draft for
   later), as a blog article.
8. **Merges:** the sub-tasks' branches merge into the story branch `feature/CVJ-65-blog` without a PR each; the user
   merges the story's PR into `development`.
9. **The MDX editor later.** Articles are files, written by hand or by an agent, with an author guide and an agent
   guide as articles.

## What is ported, and where it goes

Everything lands in `examples/react-demo` (its own `package.json`): the libraries stay free of it.

| From the boilerplate                                                                                                                       | Here                   | Notes                                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vite.config.ts`'s MDX lines                                                                                                               | the same               | `@mdx-js/rollup` (`.mdx` only, remark-gfm, remark-frontmatter), `enforce: 'pre'`, skipping `?raw`; React over `.mdx`                                                                                                                                                                                                     |
| `plugins/blogArticles.ts`, `src/lib/articleFrontmatter.ts`, `localizedText.ts`, `languages.ts`                                             | `plugins/`, `src/lib/` | The manifest `virtual:blog-articles`: eager metadata, a lazy chunk per body, drafts dropped from builds, validation that fails the build naming the file. `languages` = `['en']`                                                                                                                                         |
| `src/views/blog/` (registry, page, index with list and cards, article, body, embeds, components map, page meta)                            | `src/views/blog/`      | Without the MDX editor's hooks and the i18n catalog: the words in one English module, keyed as the boilerplate's so a catalog can replace it                                                                                                                                                                             |
| `articles/app-pages/`                                                                                                                      | the same               | MDX pages outside `/blog`: **`publish-a-skill.mdx` at `/publish-a-skill`**                                                                                                                                                                                                                                               |
| The design system's parts the blog uses                                                                                                    | `src/design-system/`   | The theme (light and dark), content (`markdownComponents`, `CodeBlock`, `InlineCode`, `ProseTable`, `Figure`, `MermaidDiagram` loaded lazily, `DocumentSections`), cards, `Breadcrumbs`, `ViewToggle` / `IconAction`, `SearchField`, `DataTable` and its table parts. Ported as they are, less what the blog doesn't use |
| The head and static pages (`DocumentHead`, `documentHead.ts`, route handles, `entry-server.tsx`, `scripts/prerender.mjs`, the dist checks) | `src/`, `scripts/`     | `npm run build:static`, which `pages.yml` runs instead of `build`                                                                                                                                                                                                                                                        |

**New here:** a `Conversation` embed, so an article can play a session where it explains it (`<Conversation
src="/sample-session.jsonl" />`, through `@conversationjs/react`'s `TranscriptPlayer`), and the template's example
can play inside "Publish a skill".

## The shell

The site's header becomes MUI (an app bar with the name, the menu and a light/dark switch), over react-router:

| Menu            | Path                    | What                                                |
| --------------- | ----------------------- | --------------------------------------------------- |
| Player          | `/`                     | as now                                              |
| Export GIF      | `/export`               | as now (`#export` redirects)                        |
| Get the code    | `/code`                 | as now (`#code`, `#react` redirect)                 |
| Blog            | `/blog`, `/blog/<path>` | the index (folders, list or cards) and each article |
| Publish a skill | `/publish-a-skill`      | `articles/app-pages/publish-a-skill.mdx`            |

The three existing pages keep their own CSS inside the new shell; restyling them in MUI is not part of this story.
GitHub Pages serves a pre-rendered `index.html` per path; any other path gets `404.html`, the app, which shows "not
found".

## Content in this story

- **Publish a skill** (`app-pages/publish-a-skill.mdx`): what the page gives a skill's author (with the live example
  embedded), the two ways (with an agent, by hand), masking the conversation, publishing, a custom domain, and links
  to the template and its README.
- **The blog's introduction** (`articles/index.mdx`) and **Writing an article**: the author guide and the agent guide
  (`writing-an-article/guide.mdx`, `agent-guide.mdx`), adapted from the boilerplate's. Their folder is a draft
  (`draft: true` in its `index.mdx`, which drafts everything under it): the user chose, 2026-12-04, to keep them off the
  published site, on the dev server only.
- **The GIF export article**, from `docs/articles/gif-export.md`, its images beside it.
- A link to "Publish a skill" from the repository's `README.md`.

## Sub-tasks

1. **The shell:** MUI and its theme, react-router, the five paths, the hash redirects, the header and menu.
2. **The design system:** the ported components the blog uses, with their tests.
3. **The MDX pipeline:** the Vite plugin, the manifest, the frontmatter schema, validation, drafts; tests.
4. **The blog's screens:** the registry, index (list and cards), article (header, body, outline), embeds including
   `Conversation`, app pages; and the author and agent guides with the draft fixture, which the screens' tests stand
   on (moved here from 6); tests.
5. **The head and static pages:** per-page title, description, share tags; `entry-server.tsx`, `prerender.mjs`,
   `404.html`, the dist checks; `pages.yml` builds static.
6. **The content:** "Publish a skill", the GIF export article, the README link.
7. **The docs:** `ARCHITECTURE.md`, `docs/DESIGN.md` ("The site"), the example app's README.

## Built (2026-12-04)

All seven sub-tasks, merged into `feature/CVJ-65-blog`:

- **CVJ-66, the shell:** MUI and the theme (WCAG AA text colours checked), react-router, the five paths, the hash
  redirects; the header's scheme switch is the Player's.
- **CVJ-67, the design system:** the components the blog uses, with their tests (axe's WCAG A/AA checks).
- **CVJ-68, the pipeline:** the manifest plugin and the frontmatter schema; the languages a file may be in are a
  parameter, so the translation rules stay tested while the site ships English alone.
- **CVJ-69, the screens:** with `src/i18n.ts`, a stand-in with react-i18next's surface over one English catalog; the
  `Conversation` embed; `AppPage`; the guides and the draft fixture.
- **CVJ-70, the head and static pages:** all ten pages render in Node, Get the code and Export GIF included (the code
  preview's store got a server snapshot). Found by checking the built pages with JavaScript off and with a light
  reader: the theme defaults to dark (MUI's `:root` variables were light), and `app.css` follows MUI's scheme
  attribute.
- **CVJ-71, the content:** Publish a skill, the GIF export article (from `docs/articles/`, with a cover of its own), the
  README's links.
- **CVJ-72, the docs:** `docs/DESIGN.md` ("The site"), `ARCHITECTURE.md`, the site's README.

The blog's tests are the boilerplate's, rewritten for these articles: 550 tests in all. `npm run build:static`,
`check:static-build` and `check:blog-build` pass with `VITE_SITE_URL=https://conversationjs.dev DEPLOY_TARGET=gh`.

## Later

- The MDX editor (dev-only, ~4,000 lines in the boilerplate).
- Hebrew (react-i18next, the language switch, right to left), with the articles' `.he.mdx`.
- Restyling the Player, Export GIF and Get the code pages in MUI.
