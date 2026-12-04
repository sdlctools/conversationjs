import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agentFiles, SKILL_DESCRIPTION, SKILL_NAME, SKILLS_INDEX, SKILLS_INDEX_SCHEMA, siteRootFrom } from '../plugins/agentFiles';

/* The site's files for agents (plugins/agentFiles.ts, docs/design/for-agents.md): one source, the For agents page. */

const PAGE = readFileSync(resolve(__dirname, '../src/views/blog/articles/app-pages/for-agents.mdx'), 'utf8');
const files = (root?: string) => agentFiles({ page: PAGE, pages: [{ path: '/blog/x/y', title: 'An article', summary: 'About it' }], root });

describe('the files for agents', () => {
    it('are four, by name under the site', () => {
        expect(Object.keys(files())).toEqual(['for-agents.md', `skills/${SKILL_NAME}/SKILL.md`, 'llms.txt', SKILLS_INDEX]);
    });

    it('list the skill in the Agent Skills discovery index, for `npx skills add conversationjs.dev`', () => {
        const all = files('https://conversationjs.dev/');
        const skill = all[`skills/${SKILL_NAME}/SKILL.md`]!;
        const index = JSON.parse(all[SKILLS_INDEX]!) as { $schema: string; skills: Record<string, string>[] };
        expect(SKILLS_INDEX).toBe('.well-known/agent-skills/index.json');
        expect(index.$schema).toBe(SKILLS_INDEX_SCHEMA);
        expect(index.skills).toHaveLength(1);
        const [entry] = index.skills;
        expect(entry).toMatchObject({ name: SKILL_NAME, type: 'skill-md', description: SKILL_DESCRIPTION });
        // The CLI's rules: a lowercase name, a description of at most 1024 characters.
        expect(entry!.name).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
        expect(entry!.description!.length).toBeLessThanOrEqual(1024);
        // The address resolves to the skill from the index's own, under any base; the digest is of the bytes served.
        expect(new URL(entry!.url!, `https://conversationjs.dev/${SKILLS_INDEX}`).href).toBe(`https://conversationjs.dev/skills/${SKILL_NAME}/SKILL.md`);
        expect(new URL(entry!.url!, `https://example.org/app/${SKILLS_INDEX}`).href).toBe(`https://example.org/app/skills/${SKILL_NAME}/SKILL.md`);
        expect(entry!.digest).toBe(`sha256:${createHash('sha256').update(Buffer.from(skill, 'utf8')).digest('hex')}`);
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

    it("install the skill from the site's index first, without a question, then by hand", () => {
        const section = PAGE.slice(PAGE.indexOf('## 9. Install this as a skill'));
        const npx = section.indexOf('npx --yes skills add conversationjs.dev -g -a claude-code -y');
        expect(npx).toBeGreaterThan(0);
        expect(section.indexOf('curl -fsSL https://conversationjs.dev/skills/conversationjs/SKILL.md')).toBeGreaterThan(npx);
    });
});
