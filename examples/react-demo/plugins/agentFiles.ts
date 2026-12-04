import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';
import { readArticlesDir } from './blogArticles.ts';
import { isAppPagePath, readArticleFiles, splitFrontmatter } from '../src/lib/articleFrontmatter.ts';

/**
 * **The site's files for agents** (CVJ-73, CVJ-74, docs/design/for-agents.md), all from one source, the For agents
 * page (`articles/app-pages/for-agents.mdx`, plain Markdown), and the blog's manifest:
 *
 * - `for-agents.md`: the page as Markdown (its title and summary, then its text);
 * - `skills/conversationjs/SKILL.md`: the same recipes as a Claude Code skill (its own front matter, the page's text
 *   less what only the page says: where to find the Markdown, how to install the skill);
 * - `llms.txt`: the site's entry point for agents (llmstxt.org): what conversationjs is, then links;
 * - `.well-known/agent-skills/index.json`: the skill in the Agent Skills discovery index (schema 0.2.0), so
 *   `npx skills add conversationjs.dev` finds it: its name, description, address and sha256.
 *
 * Emitted by a build, served by the dev server. With the site's address (`VITE_SITE_URL`), every link is absolute:
 * these files are read on their own, away from the site.
 */

export const SKILL_NAME = 'conversationjs';

/** When the skill applies: what Claude reads to decide whether to load it. */
export const SKILL_DESCRIPTION =
    "Shows, shares, publishes or measures Claude Code sessions with conversationjs: a session player on a web page (plain HTML or any framework), a landing page for the user's skill with a recorded conversation, a session log with its secrets masked, a GIF of a session, what a session cost, a running session followed live, and finding the right session's log. Use when the user asks for any of these.";

/** The Agent Skills discovery index's schema, and where the index lives (the `skills` CLI reads it there). */
export const SKILLS_INDEX_SCHEMA = 'https://schemas.agentskills.io/discovery/0.2.0/schema.json';
export const SKILLS_INDEX = '.well-known/agent-skills/index.json';

/** The page's paragraph that points to the other forms, and its section on installing the skill: the page's alone. */
const PAGE_ONLY_PARAGRAPH = /^The same text is available as Markdown.*\n\n/m;
const PAGE_ONLY_SECTION = /\n## \d+\. Install this as a skill\n[\s\S]*$/;

/** `https://conversationjs.dev/` from `VITE_SITE_URL` and the base, or `undefined` (then links stay site-relative). */
export const siteRootFrom = (siteUrl: string | undefined, base = '/'): string | undefined => {
    if (siteUrl === undefined || siteUrl.trim() === '') return undefined;
    try {
        return new URL(base.endsWith('/') ? base : `${base}/`, siteUrl.trim()).href;
    } catch {
        return undefined;
    }
};

/** A Markdown text's site-relative links (`](/code)`) made absolute, where the site's address is known. */
const absoluteLinks = (markdown: string, root: string | undefined): string => (root === undefined ? markdown : markdown.replace(/\]\(\/(?!\/)/g, `](${root}`));

/** The quoted YAML scalar of a text: it may hold a colon. */
const yamlString = (text: string): string => JSON.stringify(text);

export type AgentFilesInput = {
    /** The For agents page's file, as written. */
    page: string;
    /** The blog's published pages: path under the site, title, summary. */
    pages: readonly { path: string; title: string; summary?: string }[];
    root: string | undefined;
};

/** **The files**, by name under the site's root. Pure. */
export const agentFiles = ({ page, pages, root }: AgentFilesInput): Record<string, string> => {
    const { yaml, body } = splitFrontmatter(page);
    const field = (key: string) =>
        new RegExp(`^${key}:\\s*(.+)$`, 'm')
            .exec(yaml ?? '')?.[1]
            ?.trim()
            .replace(/^"(.*)"$/, '$1');
    const title = field('title') ?? 'For agents';
    const summary = field('summary') ?? '';
    const text = absoluteLinks(body.trim(), root);
    const at = (path: string) => (root === undefined ? path : `${root}${path.replace(/^\//, '')}`);

    const markdown = `# ${title}\n\n> ${summary}\n\n${text}\n`;
    const skill = [
        '---',
        `name: ${SKILL_NAME}`,
        `description: ${yamlString(SKILL_DESCRIPTION)}`,
        '---',
        '',
        `# ${SKILL_NAME}`,
        '',
        text.replace(PAGE_ONLY_PARAGRAPH, '').replace(PAGE_ONLY_SECTION, '').trim(),
        '',
    ].join('\n');
    const llms = [
        '# conversationjs',
        '',
        '> Claude Code session logs, replayed as a live terminal in the browser: a finished session or one still being written, with its stats, as an animated GIF, or embedded in any web page. MIT-licensed npm packages under @conversationjs.',
        '',
        `Coding agents: start with [For agents](${at('/for-agents.md')}), the recipes for what a user may ask (a player on a page, publishing a skill, masking a log, a GIF, a session's cost, a live session). The rules there apply to every task: ask before reading the user's conversation logs, and mask a log before it is published.`,
        '',
        '## Docs',
        '',
        `- [For agents](${at('/for-agents.md')}): what an agent can do with conversationjs for its user, as recipes`,
        `- [The conversationjs skill](${at(`/skills/${SKILL_NAME}/SKILL.md`)}): the same recipes as a Claude Code skill`,
        `- [Publish a skill](${at('/publish-a-skill')}): a landing page for a Claude Code skill, from the skill page template`,
        `- [Get the code](${at('/code')}): the code to embed a session, for HTML, React, Vue, Angular and Svelte`,
        ...['element', 'react', 'core', 'redact', 'export', 'server'].map(
            (name) =>
                `- [@conversationjs/${name}](https://raw.githubusercontent.com/sdlctools/conversationjs/main/packages/${name}/README.md): the package's README`,
        ),
        '',
        '## Optional',
        '',
        ...pages.map((entry) => `- [${entry.title}](${at(entry.path)})${entry.summary ? `: ${entry.summary}` : ''}`),
        '- [The repository](https://github.com/sdlctools/conversationjs): the source, and AGENTS.md for agents working on it',
        '',
    ].join('\n');
    // The skill's address relative to the index, so it holds under any base; its digest, of the bytes served.
    const index = {
        $schema: SKILLS_INDEX_SCHEMA,
        skills: [
            {
                name: SKILL_NAME,
                type: 'skill-md',
                description: SKILL_DESCRIPTION,
                url: `../../skills/${SKILL_NAME}/SKILL.md`,
                digest: `sha256:${createHash('sha256').update(skill, 'utf8').digest('hex')}`,
            },
        ],
    };
    return {
        'for-agents.md': markdown,
        [`skills/${SKILL_NAME}/SKILL.md`]: skill,
        'llms.txt': llms,
        [SKILLS_INDEX]: `${JSON.stringify(index, null, 4)}\n`,
    };
};

/** The blog's published articles, as `llms.txt` lists them. */
const publishedArticles = (articlesDir: string): AgentFilesInput['pages'] =>
    readArticleFiles(readArticlesDir(articlesDir))
        .entries.filter((entry) => entry.kind === 'article' && entry.language === 'en' && !entry.draft && !isAppPagePath(entry.path))
        .map((entry) => ({ path: `/blog/${entry.path}`, title: entry.meta.title, summary: entry.meta.summary }));

export function agentFilesPlugin({ articlesDir, siteUrl, base = '/' }: { articlesDir: string; siteUrl?: string; base?: string }): Plugin {
    const files = () =>
        agentFiles({
            page: readFileSync(join(articlesDir, 'app-pages/for-agents.mdx'), 'utf8'),
            pages: publishedArticles(articlesDir),
            root: siteRootFrom(siteUrl, base),
        });
    const TYPES: Record<string, string> = {
        '.md': 'text/markdown; charset=utf-8',
        '.txt': 'text/plain; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
    };
    let serverBuild = false;
    return {
        name: 'agent-files',
        configResolved(config) {
            serverBuild = Boolean(config.build.ssr);
        },
        // A build: the files beside the site's own (not in the server bundle the static build renders with).
        generateBundle() {
            if (serverBuild) return;
            for (const [fileName, source] of Object.entries(files())) this.emitFile({ type: 'asset', fileName, source });
        },
        // `npm run dev`: the same, at the same addresses, made fresh on each request.
        configureServer(server) {
            server.middlewares.use((request, response, next) => {
                const path = (request.url ?? '').split('?')[0]!.replace(/^\//, '');
                const source = files()[path];
                if (source === undefined) return next();
                response.setHeader('Content-Type', TYPES[path.slice(path.lastIndexOf('.'))] ?? 'text/plain; charset=utf-8');
                response.end(source);
            });
        },
    };
}
