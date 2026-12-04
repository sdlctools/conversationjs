import { describe, expect, it } from 'vitest';

import { documentHeadTags, pageUrlOf, siteRootOf, type DocumentHeadInput, type HeadTag } from './documentHead';

/*
  The head's tags as data. The site ships English alone, so the cases of the boilerplate's test about a language's
  prefix, the hreflang alternates and the canonical of a page not written in its language return with a second
  language (docs/design/blog.md); the code that writes them is ported unchanged.
*/

const input = (over: Partial<DocumentHeadInput> = {}): DocumentHeadInput => ({
    language: 'en',
    path: '/blog/writing-an-article/guide',
    name: 'The author guide',
    description: 'A first look.',
    siteName: 'conversationjs',
    kind: 'article',
    published: '2026-11-28',
    modified: '2026-11-29',
    tags: ['start', 'shell'],
    languages: ['en'],
    index: true,
    siteRoot: 'https://example.org/',
    image: { url: '/assets/cover-abc.png', alt: 'A sketch.' },
    ...over,
});

const meta = (tags: HeadTag[], key: string): string[] =>
    tags.flatMap((tag) => (tag.tag === 'meta' && ('name' in tag ? tag.name : tag.property) === key ? [tag.content] : []));
const links = (tags: HeadTag[], rel: string) =>
    tags.flatMap((tag) => (tag.tag === 'link' && tag.rel === rel ? [{ href: tag.href, hrefLang: tag.hrefLang }] : []));

describe('siteRootOf', () => {
    it("is the site's origin with the deployment's base, ending in a slash", () => {
        expect(siteRootOf('https://example.org', '/')).toBe('https://example.org/');
        expect(siteRootOf('https://example.org/', '/app/')).toBe('https://example.org/app/');
        expect(siteRootOf(' https://example.org/ignored/path ', '/app')).toBe('https://example.org/app/');
    });

    it('is undefined for none, an empty one, or not a web URL', () => {
        expect(siteRootOf(undefined, '/')).toBeUndefined();
        expect(siteRootOf('  ', '/')).toBeUndefined();
        expect(siteRootOf('example.org', '/')).toBeUndefined();
        expect(siteRootOf('ftp://example.org', '/')).toBeUndefined();
    });
});

describe('pageUrlOf', () => {
    it('is the page under the root, ending in a slash', () => {
        expect(pageUrlOf('https://example.org/', '/', 'en')).toBe('https://example.org/');
        expect(pageUrlOf('https://example.org/app/', '/blog/x', 'en')).toBe('https://example.org/app/blog/x/');
        expect(pageUrlOf('https://example.org/', '/blog/x/', 'en')).toBe('https://example.org/blog/x/');
    });
});

describe('documentHeadTags', () => {
    it('writes the description and the canonical, absolute, and no alternates for a page in one language', () => {
        const tags = documentHeadTags(input());
        expect(meta(tags, 'description')).toEqual(['A first look.']);
        expect(links(tags, 'canonical')).toEqual([{ href: 'https://example.org/blog/writing-an-article/guide/', hrefLang: undefined }]);
        expect(links(tags, 'alternate')).toEqual([]);
        expect(meta(tags, 'og:url')).toEqual(['https://example.org/blog/writing-an-article/guide/']);
        expect(meta(tags, 'og:locale')).toEqual(['en_US']);
        expect(meta(tags, 'og:locale:alternate')).toEqual([]);
        expect(meta(tags, 'robots')).toEqual([]);
    });

    it("writes an article's type, dates and tags, and its image absolute with its type and words", () => {
        const tags = documentHeadTags(input());
        expect(meta(tags, 'og:type')).toEqual(['article']);
        expect(meta(tags, 'og:title')).toEqual(['The author guide']);
        expect(meta(tags, 'og:site_name')).toEqual(['conversationjs']);
        expect(meta(tags, 'article:published_time')).toEqual(['2026-11-28']);
        expect(meta(tags, 'article:modified_time')).toEqual(['2026-11-29']);
        expect(meta(tags, 'article:tag')).toEqual(['start', 'shell']);
        expect(meta(tags, 'og:image')).toEqual(['https://example.org/assets/cover-abc.png']);
        expect(meta(tags, 'og:image:type')).toEqual(['image/png']);
        expect(meta(tags, 'og:image:alt')).toEqual(['A sketch.']);
        expect(meta(tags, 'twitter:card')).toEqual(['summary_large_image']);
        expect(meta(tags, 'twitter:image')).toEqual(['https://example.org/assets/cover-abc.png']);
    });

    it('leaves a website without article tags, and an image already absolute as it is', () => {
        const tags = documentHeadTags(input({ kind: 'website', image: { url: 'https://cdn.example.net/x.jpg' } }));
        expect(meta(tags, 'og:type')).toEqual(['website']);
        expect(meta(tags, 'article:tag')).toEqual([]);
        expect(meta(tags, 'og:image')).toEqual(['https://cdn.example.net/x.jpg']);
        expect(meta(tags, 'og:image:type')).toEqual(['image/jpeg']);
        expect(meta(tags, 'og:image:alt')).toEqual([]);
    });

    it("without the site's address, leaves out every tag that needs an absolute URL", () => {
        const tags = documentHeadTags(input({ siteRoot: undefined }));
        expect(links(tags, 'canonical')).toEqual([]);
        expect(links(tags, 'alternate')).toEqual([]);
        expect(meta(tags, 'og:url')).toEqual([]);
        expect(meta(tags, 'og:image')).toEqual([]);
        expect(meta(tags, 'twitter:image')).toEqual([]);
        expect(meta(tags, 'twitter:card')).toEqual(['summary']);
        expect(meta(tags, 'description')).toEqual(['A first look.']);
        expect(meta(tags, 'og:title')).toEqual(['The author guide']);
    });

    it('marks a page not to index, with no canonical or alternates', () => {
        const tags = documentHeadTags(input({ index: false }));
        expect(meta(tags, 'robots')).toEqual(['noindex']);
        expect(links(tags, 'canonical')).toEqual([]);
        expect(links(tags, 'alternate')).toEqual([]);
        expect(meta(tags, 'og:url')).toEqual([]);
    });
});
