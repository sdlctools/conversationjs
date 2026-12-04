import { describe, expect, it, vi } from 'vitest';
import type { UIMatch } from 'react-router';

import { descriptionKeyOf, pageMetaOf, pageTitleOf, preloadMatches, screenIdOf, titleKeyOf } from './routeHandle';

const match = (pathname: string, handle?: object) => ({ pathname, handle }) as UIMatch;

describe('titleKeyOf', () => {
    it("is the deepest matched route's title", () => {
        expect(titleKeyOf([match('/', { title: 'pages.home' }), match('/items', { title: 'pages.items' })])).toBe('pages.items');
    });

    it("keeps an ancestor's title when the leaf names none", () => {
        expect(titleKeyOf([match('/', { title: 'pages.home' }), match('/x')])).toBe('pages.home');
    });

    it('is undefined when no route names one', () => {
        expect(titleKeyOf([match('/'), match('/x')])).toBeUndefined();
    });
});

describe('screenIdOf', () => {
    it('is the title key, so two routes with one title are one screen', () => {
        expect(screenIdOf([match('/settings/appearance', { title: 'pages.settings' })])).toBe('pages.settings');
    });

    it("falls back to the leaf's path", () => {
        expect(screenIdOf([match('/'), match('/x')])).toBe('/x');
    });
});

describe('pageTitleOf', () => {
    it('puts the most specific first and the app last', () => {
        expect(pageTitleOf('Items', 'Sample one', 'Studio')).toEqual({ heading: 'Sample one — Items', title: 'Sample one — Items — Studio' });
        expect(pageTitleOf('Items', undefined, 'Studio')).toEqual({ heading: 'Items', title: 'Items — Studio' });
    });

    it("is the app's name alone when there is nothing else", () => {
        expect(pageTitleOf(undefined, '', 'Studio')).toEqual({ heading: 'Studio', title: 'Studio' });
    });
});

describe('pageMetaOf', () => {
    it("is the deepest matched route's meta, for its match and the language", () => {
        const meta = vi.fn((m: UIMatch, language: string) => ({ title: `${m.pathname} in ${language}` }));
        expect(pageMetaOf([match('/', { meta: () => ({ title: 'root' }) }), match('/blog/x', { meta })], 'en')).toEqual({ title: '/blog/x in en' });
    });

    it('is undefined where no route describes its pages', () => {
        expect(pageMetaOf([match('/'), match('/about', { title: 'pages.about' })], 'en')).toBeUndefined();
    });
});

describe('descriptionKeyOf', () => {
    it("is the deepest matched route's description key, or undefined", () => {
        expect(descriptionKeyOf([match('/', { description: 'a' }), match('/x', { description: 'b' })])).toBe('b');
        expect(descriptionKeyOf([match('/', { description: 'a' }), match('/x')])).toBe('a');
        expect(descriptionKeyOf([match('/')])).toBeUndefined();
    });
});

describe('preloadMatches', () => {
    it("runs every matched route's preload, with its match and the language", async () => {
        const preload = vi.fn(async () => 'loaded');
        await preloadMatches([match('/'), match('/blog/x', { preload })], 'en');
        expect(preload).toHaveBeenCalledWith(expect.objectContaining({ pathname: '/blog/x' }), 'en');
    });
});
