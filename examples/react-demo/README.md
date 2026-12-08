# The site: conversationjs.dev

The example app, deployed at [conversationjs.dev](https://conversationjs.dev): the player, Export GIF, Redact, Get the code,
the blog, Publish a skill and For agents. React 19, MUI, react-router; the libraries from this repository's sources in development and
from their built packages in a build.

```sh
npm run dev                     # at the repository's root: http://127.0.0.1:5180
npm run dev:sessions            # the same, reading your own Claude Code sessions (opt-in)
npm run build && npm run build:static    # the packages, then the site with a page per address, into dist/
npm run check:static-build && npm run check:blog-build
```

| Where                                                    | What                                                                                                                                                                                                                           |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/routes.tsx`                                         | The pages, each a path, and what each tells the layout (`handle`: its title, description, the blog's meta)                                                                                                                     |
| `src/shell/`                                             | The layout (header, menu, the one `main`), the theme, the not-found page                                                                                                                                                       |
| `src/PlayerPage.tsx`, `ExportPage.tsx`, `CodePage.tsx`   | The player, Export GIF, Get the code                                                                                                                                                                                           |
| `src/code/`                                              | Get the code's preview (the library's player drawn from the options, `OptionsPreview`; the sidebar's `PreviewTransport`), editor (CodeMirror) and Live preview link (`liveLink.ts`, the contract with play.conversationjs.dev) |
| `src/redact/`                                            | Redact (`/redact`): the page, its findings table, its choices as options and as a command                                                                                                                                      |
| `src/views/blog/`                                        | The blog: its registry, screens and embeds; `articles/` holds the articles as MDX, `articles/app-pages/` pages at their own addresses                                                                                          |
| `src/views/main/`                                        | Each page's head and title (`DocumentHead`, `useShellPage`)                                                                                                                                                                    |
| `src/design-system/`                                     | The boilerplate's design system, the parts the blog uses                                                                                                                                                                       |
| `plugins/`                                               | The blog's build plugins: its manifest (`virtual:blog-articles`) and MDX                                                                                                                                                       |
| `src/entry-server.tsx`, `src/staticPages.ts`, `scripts/` | The static build: the pages rendered in Node, and the checks of `dist/`                                                                                                                                                        |

**Writing an article:** the blog's own guides, [for people](src/views/blog/articles/writing-an-article/guide.mdx) and
[for coding agents](src/views/blog/articles/writing-an-article/agent-guide.mdx). Their folder is a draft, so they are
pages of the dev server alone (`npm run dev`, `/blog/writing-an-article`), never of the published site. The design:
`docs/design/blog.md`.
