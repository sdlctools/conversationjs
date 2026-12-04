import { describe, expect, it } from 'vitest';
import routesSource from '../../routes.tsx?raw';
import { supportedLanguages } from '../../languages';
import {
    articleDocument,
    articleFiles,
    articleRelativePath,
    BLOG_ARTICLES,
    BLOG_FOLDERS,
    BLOG_ROOT,
    blogArticleCount,
    blogArticlesInTreeOrder,
    blogFolderChain,
    blogFolderContents,
    blogPageOf,
    blogParentOf,
    blogPathOf,
    compareBlogArticles,
    folderDocument,
    type BlogArticleEntry,
} from './articles';
import { MDX_EMBEDS, mdxComponents } from './mdxComponents';

/* The blog's registry, built from the shipped articles' own frontmatter. Run under Vitest, which serves like `npm run dev`: the draft is listed. */

const articlePaths = BLOG_ARTICLES.map((a) => a.path);
const folderPaths = BLOG_FOLDERS.map((f) => f.path);
const pathsIn = (folder: string) => blogFolderContents(folder).articles.map((a) => a.path);

const GUIDE = 'writing-an-article/guide';
const AGENT_GUIDE = 'writing-an-article/agent-guide';
const DRAFT = 'writing-an-article/a-draft';
const GIF_EXPORT = 'inside-conversationjs/gif-export';

describe("the blog's registry", () => {
    it('names each article and each folder once, with no overlap', () => {
        expect(new Set(articlePaths).size).toBe(articlePaths.length);
        expect(new Set(folderPaths).size).toBe(folderPaths.length);
        expect(articlePaths.filter((p) => folderPaths.includes(p))).toEqual([]);
    });

    it('files every article in a folder — or at the root — and nests every folder in one', () => {
        for (const path of [...articlePaths, ...folderPaths]) {
            const parent = blogParentOf(path);
            expect(parent === '' || folderPaths.includes(parent), `${path}'s folder ${parent}`).toBe(true);
        }
    });

    it('has an English document for every article', () => {
        const english = articleFiles().filter((f) => f.language === 'en');
        expect(english.map((f) => f.path).sort()).toEqual([...articlePaths].sort());
        expect(english.every((f) => f.hasBody)).toBe(true);
    });

    it('has every published article and folder in every language the app ships, the draft aside', () => {
        for (const article of BLOG_ARTICLES.filter((a) => !a.draft)) {
            for (const language of supportedLanguages) {
                expect(article.title[language], `${article.path} in ${language}`).toBeTruthy();
                expect(article.summary[language], `${article.path} in ${language}`).toBeTruthy();
                expect(article.languages, article.path).toContain(language);
            }
        }
        for (const folder of [...BLOG_FOLDERS, BLOG_ROOT!]) {
            for (const language of supportedLanguages) expect(folder.title[language], `${folder.path} in ${language}`).toBeTruthy();
        }
    });

    it('reads titles, dates and tags from frontmatter', () => {
        expect(BLOG_ROOT?.title).toEqual({ en: 'Blog' });
        expect(BLOG_FOLDERS.find((f) => f.path === 'writing-an-article')?.title).toEqual({ en: 'Writing an article' });
        expect(BLOG_ARTICLES.find((a) => a.path === GIF_EXPORT)).toMatchObject({
            title: { en: 'From a Claude Code session to a GIF' },
            tags: ['export', 'gif', 'rendering', 'unicode', 'arabic'],
            // Relative to `articles/`.
            image: { en: 'inside-conversationjs/gif-export/cover.png' },
            imageAlt: { en: expect.stringMatching(/^The title, From a Claude Code session to a GIF/) },
        });
        expect(BLOG_ARTICLES.find((a) => a.path === GUIDE)).toMatchObject({
            title: { en: 'The author guide' },
            date: '2026-12-04',
            tags: ['blog', 'mdx', 'guide'],
            languages: ['en'],
        });
    });

    it('lists the drafts, marked, under Vitest as in npm run dev, with an old address', () => {
        // The writing guides' folder is a draft (its index.mdx), so all three in it are: A draft by its own file too.
        expect(BLOG_ARTICLES.filter((a) => a.draft).map((a) => a.path)).toEqual([
            'writing-an-article/guide',
            'writing-an-article/agent-guide',
            DRAFT,
        ]);
        expect(BLOG_FOLDERS.filter((f) => f.draft).map((f) => f.path)).toEqual(['writing-an-article']);
        expect(BLOG_ARTICLES.filter((a) => !a.draft).map((a) => a.path)).toEqual(['inside-conversationjs/gif-export']);
        expect(BLOG_ARTICLES.find((a) => a.path === DRAFT)).toMatchObject({ languages: ['en'], redirectFrom: ['writing-an-article/draft'] });
    });

    it('is served by one route, with no line per article', () => {
        const blogRoutes = [...routesSource.matchAll(/path:\s*'(blog[^']*)'/g)].map((m) => m[1]);
        expect(blogRoutes).toEqual(['blog/*']);
    });
});

describe("the blog's tree", () => {
    it("lists a folder's contents one level down, in order", () => {
        // Folders by their `order`: Inside conversationjs (20), then Writing an article (90).
        expect(blogFolderContents('').folders.map((f) => f.path)).toEqual(['inside-conversationjs', 'writing-an-article']);
        expect(pathsIn('')).toEqual([]);
        expect(pathsIn('inside-conversationjs')).toEqual([GIF_EXPORT]);
        // Pinned by `order`: the guide (10), the agent guide (20), the draft (30).
        expect(pathsIn('writing-an-article')).toEqual([GUIDE, AGENT_GUIDE, DRAFT]);
        expect(blogArticleCount('writing-an-article')).toBe(3);
        expect(blogArticlesInTreeOrder()).toEqual([
            ...blogFolderContents('inside-conversationjs').articles,
            ...blogFolderContents('writing-an-article').articles,
        ]);
    });

    it('puts pinned articles first, then dated newest first, then by title', () => {
        const entry = (path: string, more: Partial<BlogArticleEntry> = {}): BlogArticleEntry => ({
            path,
            title: { en: path },
            summary: { en: '' },
            draft: false,
            languages: ['en'],
            ...more,
        });
        const sorted = [
            entry('b-undated'),
            entry('old', { date: '2025-01-01' }),
            entry('pinned-2', { order: 2 }),
            entry('a-undated'),
            entry('new', { date: '2026-06-01' }),
            entry('pinned-1', { order: 1 }),
        ].sort(compareBlogArticles);
        expect(sorted.map((a) => a.path)).toEqual(['pinned-1', 'pinned-2', 'new', 'old', 'a-undated', 'b-undated']);
    });

    it('walks the folders above an article, for breadcrumbs', () => {
        expect(blogFolderChain(GUIDE).map((f) => f.path)).toEqual(['writing-an-article']);
        expect(blogFolderChain('top-level')).toEqual([]);
    });

    it("finds each page's document: an article's, and a folder's introduction where it has one", () => {
        expect(articleDocument(GUIDE, 'en')?.language).toBe('en');
        expect(articleDocument(DRAFT, 'en')?.language).toBe('en');
        expect(articleDocument('nowhere', 'en')).toBeUndefined();
        // The blog's own index has an introduction; a folder whose index is frontmatter alone has none.
        expect(folderDocument('', 'en')?.language).toBe('en');
        expect(folderDocument('writing-an-article', 'en')).toBeUndefined();
    });

    it('tells what each address under /blog/ is', () => {
        expect(blogPageOf('')).toEqual({ kind: 'folder', folder: undefined });
        expect(blogPageOf('writing-an-article')).toMatchObject({ kind: 'folder', folder: { path: 'writing-an-article' } });
        expect(blogPageOf(GUIDE)).toMatchObject({ kind: 'article', article: { path: GUIDE } });
        expect(blogPageOf('writing-an-article/draft')).toMatchObject({ kind: 'redirect', to: { path: DRAFT } });
        expect(blogPageOf('nowhere')).toEqual({ kind: 'missing' });
        expect(blogPathOf('/blog/writing-an-article/')).toBe('writing-an-article');
        expect(blogPathOf('/blog')).toBe('');
    });

    it("resolves a file's relative path against its folder", () => {
        expect(articleRelativePath('getting-started/first-steps', './cover.png')).toBe('getting-started/cover.png');
        expect(articleRelativePath('a/b/c', '../d.png')).toBe('a/d.png');
        expect(articleRelativePath('index', './x.jpg')).toBe('x.jpg');
    });
});

describe('what an article may embed', () => {
    it('is one list, each named, described and shown by example, every one of them in the map', () => {
        const map = mdxComponents({ code: 'Code', table: 'Table', task: { done: 'Done', open: 'Open' }, diagram: { diagram: 'D', source: 'S', error: 'E' } });
        expect(MDX_EMBEDS.map((e) => e.name)).toEqual(['ArticleImage', 'EmbedRow', 'NavCards', 'RecentArticles', 'Conversation']);
        for (const embed of MDX_EMBEDS) {
            expect(map[embed.name], embed.name).toBe(embed.component);
            expect(embed.description, embed.name).not.toBe('');
            expect(embed.example, embed.name).toContain(`<${embed.name}`);
        }
        // Markdown is the design system's: headings, code, tables.
        for (const tag of ['h2', 'h3', 'p', 'a', 'pre', 'code', 'table', 'ul', 'ol', 'li']) expect(map[tag], tag).toBeDefined();
    });
});
