import { describe, expect, it } from 'vitest';

import {
    articleFileName,
    joinFrontmatter,
    keysFor,
    parseFrontmatterYaml,
    readArticleFiles,
    splitFrontmatter,
    topLevelHeadingLine,
    validateFrontmatter,
    FRONTMATTER_KEYS,
    TRANSLATION_KEYS,
} from './articleFrontmatter';
import { localizedText, localizedTextOf } from './localizedText';

/* The Blog's frontmatter schema, pure: the file's text, its name, each key's rule, and the files held to each other. */

const issuesOf = (data: unknown, kind: 'article' | 'folder' = 'article', language = 'en') =>
    validateFrontmatter(data, { kind, language }).issues.map((issue) => issue.message);

describe("a file's text", () => {
    it('splits into its YAML and its body, and joins back into the same file', () => {
        const file = '---\ntitle: A\nsummary: B\n---\n\n## Body\n';
        const { yaml, body } = splitFrontmatter(file);
        expect(yaml).toBe('title: A\nsummary: B\n');
        expect(body).toBe('## Body\n');
        expect(joinFrontmatter(yaml, body)).toBe(file);
        expect(splitFrontmatter('No block')).toEqual({ yaml: undefined, body: 'No block' });
        expect(joinFrontmatter('title: A', '')).toBe('---\ntitle: A\n---\n');
    });

    it('parses YAML, or says on which line it does not', () => {
        expect(parseFrontmatterYaml('title: A\ntags: [a, b]\n')).toEqual({ ok: true, data: { title: 'A', tags: ['a', 'b'] } });
        const bad = parseFrontmatterYaml('title: A\nsummary: [unclosed\n');
        expect(bad.ok).toBe(false);
    });

    it('finds a # heading outside fenced code only', () => {
        expect(topLevelHeadingLine('## Fine\n\n### Fine too\n')).toBeUndefined();
        expect(topLevelHeadingLine('Words\n\n# Title\n')).toBe('# Title');
        expect(topLevelHeadingLine('```sh\n# a comment\n```\n')).toBeUndefined();
        expect(topLevelHeadingLine('````mdx\n```js\n```\n# still code\n````\n')).toBeUndefined();
        expect(topLevelHeadingLine('#hashtag is no heading\n')).toBeUndefined();
    });
});

describe("a file's name", () => {
    it('is an article or a folder, in a language', () => {
        expect(articleFileName('getting-started/first-steps.mdx')).toEqual({
            file: 'getting-started/first-steps',
            path: 'getting-started/first-steps',
            language: 'en',
            kind: 'article',
        });
        expect(articleFileName('getting-started/first-steps.he.mdx')).toMatchObject({ path: 'getting-started/first-steps', language: 'he', kind: 'article' });
        expect(articleFileName('getting-started/index.mdx')).toMatchObject({ path: 'getting-started', kind: 'folder' });
        expect(articleFileName('index.he.mdx')).toMatchObject({ path: '', language: 'he', kind: 'folder' });
    });
});

describe('the schema', () => {
    it('takes a whole article, and gives it back typed', () => {
        const data = {
            title: 'T',
            summary: 'S',
            description: 'D',
            order: 1,
            date: '2026-11-28',
            updated: '2026-11-29',
            tags: ['a'],
            draft: false,
            image: './cover.png',
            imageAlt: 'A cover',
            redirectFrom: ['old/path'],
        };
        expect(validateFrontmatter(data, { kind: 'article', language: 'en' })).toEqual({ frontmatter: data, issues: [] });
    });

    it("requires a title, and an article's summary", () => {
        expect(issuesOf(undefined)).toEqual(['has no frontmatter — a --- block at its top holding at least its title']);
        expect(issuesOf({ summary: 'S' })).toEqual(['title is required']);
        expect(issuesOf({ title: 'T' })).toEqual(['summary is required']);
        expect(issuesOf({ title: 'T' }, 'folder')).toEqual([]);
    });

    it('refuses unknown keys, bad values and a broken image pair', () => {
        expect(issuesOf({ title: 'T', summary: 'S', slug: 'x' })).toEqual(['unknown key "slug"']);
        expect(issuesOf({ title: 'T', summary: 'S', date: '2026-02-30' })).toEqual(['date must be a date, YYYY-MM-DD']);
        expect(issuesOf({ title: 'T', summary: 'S', order: 'first' })).toEqual(['order must be a number']);
        expect(issuesOf({ title: 'T', summary: 'S', tags: 'a' })).toEqual(['tags must be a list of words']);
        expect(issuesOf({ title: 'T', summary: 'S', draft: 'yes' })).toEqual(['draft must be true or false']);
        expect(issuesOf({ title: 'T', summary: 'S', image: '/abs.png', imageAlt: 'x' })[0]).toMatch(/^image must be a PNG or JPEG/);
        expect(issuesOf({ title: 'T', summary: 'S', image: './a.gif', imageAlt: 'x' })[0]).toMatch(/^image must be a PNG or JPEG/);
        expect(issuesOf({ title: 'T', summary: 'S', image: './a.png' })).toEqual(['imageAlt is required with an image — what the image shows']);
        expect(issuesOf({ title: 'T', summary: 'S', redirectFrom: ['/lead/slash'] })[0]).toMatch(/^redirectFrom must be a list of Blog paths/);
    });

    it("keeps the structural keys in the English file, and the folder's keys to a folder", () => {
        expect(issuesOf({ title: 'T', summary: 'S', date: '2026-01-01' }, 'article', 'he')[0]).toMatch(/^"date" belongs to the English file/);
        expect(issuesOf({ title: 'T', summary: 'S', imageAlt: 'Words' }, 'article', 'he')).toEqual([]);
        expect(issuesOf({ title: 'T', tags: ['a'] }, 'folder')[0]).toMatch(/^"tags" is not a folder's/);
        expect(keysFor('article', 'en')).toEqual(FRONTMATTER_KEYS);
        expect(keysFor('article', 'he')).toEqual(TRANSLATION_KEYS);
        expect(keysFor('folder', 'he')).not.toContain('order');
        expect(keysFor('folder', 'en')).toContain('draft');
        expect(issuesOf({ title: 'T', draft: true }, 'folder')).toEqual([]);
        expect(issuesOf({ title: 'T', draft: true }, 'folder', 'he')[0]).toMatch(/^"draft" is not a folder's/);
    });
});

describe('the files held to each other', () => {
    const file = (name: string, text: string) => ({ name, text });
    // The site ships English alone (src/languages.ts); the translation rules are held with Hebrew accepted too.
    const WITH_HEBREW = ['en', 'he'];

    it('refuses a translation while the site ships English alone', () => {
        const { errors } = readArticleFiles([
            file('a.mdx', '---\ntitle: A\nsummary: S\n---\n\nWords.\n'),
            file('a.he.mdx', '---\ntitle: א\nsummary: ס\n---\n'),
        ]);
        expect(errors).toEqual(['articles/a.he.mdx: "he" is not a language the site ships (en)']);
    });

    it("reads the Blog, a draft's translation marked a draft too", () => {
        const { entries, errors, warnings } = readArticleFiles(
            [
                file('news/index.mdx', '---\ntitle: News\n---\n'),
                file('news/soon.mdx', '---\ntitle: Soon\nsummary: S\ndraft: true\n---\n\nWords.\n'),
                file('news/soon.he.mdx', '---\ntitle: בקרוב\nsummary: ס\n---\n'),
            ],
            WITH_HEBREW,
        );
        expect(errors).toEqual([]);
        expect(warnings).toEqual([]);
        expect(entries.map((e) => [e.file, e.hasBody, e.draft])).toEqual([
            ['news/index', false, false],
            ['news/soon.he', false, true],
            ['news/soon', true, true],
        ]);
    });

    it("marks a draft folder's pages drafts, at every depth, and no others", () => {
        const { entries, errors } = readArticleFiles([
            file('notes/index.mdx', '---\ntitle: Notes\ndraft: true\n---\n'),
            file('notes/one.mdx', '---\ntitle: One\nsummary: S\n---\n\nWords.\n'),
            file('notes/deep/two.mdx', '---\ntitle: Two\nsummary: S\n---\n\nWords.\n'),
            file('notesbook/three.mdx', '---\ntitle: Three\nsummary: S\n---\n\nWords.\n'),
            file('four.mdx', '---\ntitle: Four\nsummary: S\n---\n\nWords.\n'),
        ]);
        expect(errors).toEqual([]);
        expect(entries.map((e) => [e.file, e.draft])).toEqual([
            ['four', false],
            ['notes/deep/two', true],
            ['notes/index', true],
            ['notes/one', true],
            ['notesbook/three', false],
        ]);
    });

    it('names each file that fails, and warns of a folder with no index', () => {
        const { errors, warnings } = readArticleFiles(
            [
                file('a.mdx', '---\ntitle: A\nsummary: S\n---\n'),
                file('b.fr.mdx', '---\ntitle: B\nsummary: S\n---\n\nMots.\n'),
                file('c.he.mdx', '---\ntitle: C\nsummary: S\n---\n'),
                file('d.mdx', '---\ntitle: [\n---\n\nWords.\n'),
                file('e/f.mdx', '---\ntitle: F\nsummary: S\nredirectFrom: [a]\n---\n\nWords.\n'),
                file('g.mdx', '---\ntitle: G\nsummary: S\n---\n\n# G\n'),
            ],
            WITH_HEBREW,
        );
        expect(errors).toEqual([
            "articles/a.mdx: has no body — the English file is the article's document, which every language falls back to",
            'articles/b.fr.mdx: "fr" is not a language the site ships (en, he)',
            expect.stringMatching(/^articles\/d\.mdx: its frontmatter does not parse \(line \d+\)/),
            'articles/g.mdx: has a # heading ("# G") — the page\'s title is its h1, so the document starts at ##',
            'articles/c.he.mdx: is a translation with no English file (c.mdx)',
        ]);
        expect(warnings).toEqual(['articles/e/: has no index.mdx — the folder is titled by its path']);
    });

    it('refuses a path that is both an article and a folder, and an old address that is a page or claimed twice', () => {
        const { errors } = readArticleFiles([
            file('x.mdx', '---\ntitle: X\nsummary: S\n---\n\nWords.\n'),
            file('x/index.mdx', '---\ntitle: X folder\n---\n'),
            file('x/y.mdx', '---\ntitle: Y\nsummary: S\nredirectFrom: [x, old]\n---\n\nWords.\n'),
            file('z.mdx', '---\ntitle: Z\nsummary: S\nredirectFrom: [old]\n---\n\nWords.\n'),
        ]);
        expect(errors).toEqual([
            'articles/x.mdx: x is both an article and a folder',
            'articles/x/y.mdx: redirectFrom x is a page of its own',
            'articles/z.mdx: redirectFrom old is claimed by articles/x/y.mdx too',
        ]);
    });
});

describe('a localized text', () => {
    it("is the language's, else English — and says which", () => {
        expect(localizedText({ en: 'Blog' }, 'en')).toBe('Blog');
        expect(localizedTextOf({ en: 'Blog' }, 'en')).toEqual({ text: 'Blog', language: 'en' });
    });
});
