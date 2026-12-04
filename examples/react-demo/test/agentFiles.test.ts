import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agentFiles, SKILL_DESCRIPTION, SKILL_NAME, siteRootFrom } from '../plugins/agentFiles';

/* The site's files for agents (plugins/agentFiles.ts, docs/design/for-agents.md): one source, the For agents page. */

const PAGE = readFileSync(resolve(__dirname, '../src/views/blog/articles/app-pages/for-agents.mdx'), 'utf8');
const files = (root?: string) => agentFiles({ page: PAGE, pages: [{ path: '/blog/x/y', title: 'An article', summary: 'About it' }], root });

describe('the files for agents', () => {
    it('are three, by name under the site', () => {
        expect(Object.keys(files())).toEqual(['for-agents.md', `skills/${SKILL_NAME}/SKILL.md`, 'llms.txt']);
    });

    it("give the page as Markdown: its title and summary, then its text, the site's links absolute", () => {
        const markdown = files('https://conversationjs.dev/')['for-agents.md']!;
        expect(markdown.startsWith('# For agents\n\n> What a coding agent can do with conversationjs')).toBe(true);
        expect(markdown).toContain('## 1. A player on a web page');
        expect(markdown).toContain('[Get the code](https://conversationjs.dev/code)');
        expect(markdown).not.toMatch(/\]\(\/[^/]/);
        // Without the site's address, the links stay the site's own.
        expect(files()['for-agents.md']).toContain('[Get the code](/code)');
    });

    it('give the same recipes as a skill: its own front matter, less what only the page says', () => {
        const skill = files('https://conversationjs.dev/')[`skills/${SKILL_NAME}/SKILL.md`]!;
        expect(skill.startsWith(`---\nname: ${SKILL_NAME}\ndescription: ${JSON.stringify(SKILL_DESCRIPTION)}\n---\n\n# ${SKILL_NAME}\n`)).toBe(true);
        expect(skill).toContain('## The rules, for every recipe');
        expect(skill).toContain("## 7. Find the session's log");
        expect(skill).not.toContain('The same text is available as Markdown');
        expect(skill).not.toContain('Install this as a skill');
    });

    it('give llms.txt: what conversationjs is, then its docs, then the published articles', () => {
        const llms = files('https://conversationjs.dev/')['llms.txt']!;
        expect(llms.startsWith('# conversationjs\n\n> ')).toBe(true);
        expect(llms).toContain('- [For agents](https://conversationjs.dev/for-agents.md): ');
        expect(llms).toContain(`- [The conversationjs skill](https://conversationjs.dev/skills/${SKILL_NAME}/SKILL.md): `);
        expect(llms).toMatch(/## Optional\n\n- \[An article\]\(https:\/\/conversationjs\.dev\/blog\/x\/y\): About it/);
    });

    it("read the site's root from VITE_SITE_URL and the base", () => {
        expect(siteRootFrom('https://conversationjs.dev')).toBe('https://conversationjs.dev/');
        expect(siteRootFrom('https://example.org/x', '/app/')).toBe('https://example.org/app/');
        expect(siteRootFrom(undefined)).toBeUndefined();
        expect(siteRootFrom(' ')).toBeUndefined();
    });
});

describe("the recipes' commands", () => {
    it("name the packages' real commands, at the published major version", () => {
        const commands = [...PAGE.matchAll(/npx --yes -p @conversationjs\/([a-z]+)@0\.1 ([a-z-]+)/g)];
        // Mask, GIF, serve and list: the recipes that run a package's command.
        expect(commands.length).toBeGreaterThanOrEqual(4);
        for (const [, name, bin] of commands) {
            const pkg = JSON.parse(readFileSync(resolve(__dirname, `../../../packages/${name}/package.json`), 'utf8')) as {
                version: string;
                bin?: Record<string, string>;
            };
            expect(Object.keys(pkg.bin ?? {}), `${name}'s commands`).toContain(bin);
            expect(pkg.version, name).toMatch(/^0\.1\./);
        }
    });
});
