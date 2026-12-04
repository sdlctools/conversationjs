import { describe, expect, it } from 'vitest';

import { blogPageMeta } from './blogPageMeta';

/* A blog page's metadata, from its path and the registry alone: what the screens title the page with, and what the head and the pre-rendering read. */

describe('blogPageMeta', () => {
    it('describes an article: its title, description, dates, tags and languages', () => {
        expect(blogPageMeta('writing-an-article/agent-guide', 'en')).toEqual({
            kind: 'article',
            path: 'writing-an-article/agent-guide',
            title: 'Writing articles: a playbook for coding agents',
            description:
                'A technical reference for coding agents that add or change articles: file layout, the frontmatter schema, the components, and how to verify.',
            published: '2026-12-04',
            modified: '2026-12-04',
            tags: ['agent', 'mdx', 'blog', 'guide'],
            languages: ['en'],
        });
    });

    it('falls back to the summary for a description, and has no image where no level has one', () => {
        const guide = blogPageMeta('writing-an-article/guide', 'en');
        expect(guide.description).toBe("Where an article's file goes, the frontmatter that describes it, and what it may embed, a playing session included.");
        expect(guide.image).toBeUndefined();
    });

    it("describes a folder by its name and summary, and the blog's own index by its description alone", () => {
        expect(blogPageMeta('writing-an-article', 'en')).toEqual({
            kind: 'folder',
            path: 'writing-an-article',
            title: 'Writing an article',
            description: 'How an article for this blog is written, for people and for coding agents.',
            languages: ['en'],
        });
        const root = blogPageMeta('', 'en');
        expect(root).toMatchObject({ kind: 'folder', path: '', languages: ['en'] });
        expect(root.title).toBeUndefined();
        expect(root.description).toMatch(/^Articles about conversationjs, the libraries/);
    });

    it("gives an old address its article's canonical path, and nothing for a missing one", () => {
        expect(blogPageMeta('writing-an-article/draft', 'en')).toEqual({
            kind: 'redirect',
            path: 'writing-an-article/a-draft',
            title: 'A draft',
            languages: ['en'],
        });
        expect(blogPageMeta('nowhere', 'en')).toEqual({ kind: 'missing', path: 'nowhere', languages: [] });
    });
});
