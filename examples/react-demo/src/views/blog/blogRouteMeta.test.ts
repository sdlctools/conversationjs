import { describe, expect, it } from 'vitest';
import type { UIMatch } from 'react-router';

import { blogImageUrl, blogRouteMeta } from './blogRouteMeta';

/* The blog route's `handle.meta`: `blogPageMeta` as the layout's head reads it. */

const at = (pathname: string) => ({ id: 'blog', pathname, params: {}, loaderData: undefined, handle: undefined }) as UIMatch;

describe('blogRouteMeta', () => {
    it('describes an article from its frontmatter, with no image of its own', () => {
        expect(blogRouteMeta(at('/blog/writing-an-article/agent-guide'), 'en')).toEqual({
            title: 'Writing articles: a playbook for coding agents',
            description:
                'A technical reference for coding agents that add or change articles: file layout, the frontmatter schema, the components, and how to verify.',
            kind: 'article',
            published: '2026-12-04',
            modified: '2026-12-04',
            tags: ['agent', 'mdx', 'blog', 'guide'],
            languages: ['en'],
            path: '/blog/writing-an-article/agent-guide',
        });
    });

    it("gives an article's share image as its published file's URL", () => {
        expect(blogRouteMeta(at('/blog/inside-conversationjs/gif-export'), 'en')).toMatchObject({
            title: 'From a Claude Code session to a GIF',
            image: blogImageUrl('inside-conversationjs/gif-export/cover.png'),
            imageAlt: expect.stringMatching(/^The title/),
        });
        expect(blogImageUrl('inside-conversationjs/gif-export/cover.png')).toMatch(/cover.*\.png/);
    });

    it('has a URL for a share image only, never for any other image beside an article', () => {
        // An image in an article's text is its own import, in its chunk: a draft's never ships.
        expect(blogImageUrl('writing-an-article/the-player.png')).toBeUndefined();
        expect(blogImageUrl('nowhere/x.png')).toBeUndefined();
    });

    it("describes a folder and the blog's index as websites, with a trailing slash tolerated", () => {
        expect(blogRouteMeta(at('/blog/writing-an-article/'), 'en')).toMatchObject({
            kind: 'website',
            path: '/blog/writing-an-article',
            title: 'Writing an article',
        });
        expect(blogRouteMeta(at('/blog'), 'en')).toMatchObject({ kind: 'website', path: '/blog', languages: ['en'] });
    });

    it("gives an old address its article's canonical path", () => {
        expect(blogRouteMeta(at('/blog/writing-an-article/draft'), 'en')).toMatchObject({ path: '/blog/writing-an-article/a-draft', title: 'A draft' });
    });

    it('marks an address that names nothing not to index', () => {
        expect(blogRouteMeta(at('/blog/no-such-article'), 'en')).toEqual({ index: false });
    });
});
