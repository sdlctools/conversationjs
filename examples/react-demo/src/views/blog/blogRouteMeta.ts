import type { UIMatch } from 'react-router';
import { shareImages } from 'virtual:blog-articles';

import type { AppLanguage } from '../../languages';
import type { PageMeta } from '../main/routeHandle';
import { blogPathOf, preloadBlogDocuments } from './articles';
import { blogPageMeta } from './blogPageMeta';

/**
 * A share image's published URL — `getting-started/cover.png` (relative to `articles/`, as `blogPageMeta` names one)
 * → its hashed URL, never inlined as data, which no link preview reads. Only the images the build's listed pages name
 * (`virtual:blog-articles`), so a draft's never ship; `undefined` for any other.
 */
export const blogImageUrl = (relative: string): string | undefined => shareImages[relative];

/**
 * **The Blog route's `handle.meta`** (`routes.tsx`) — `blogPageMeta` for the
 * address, as the shell's head reads it (`routeHandle.ts` `PageMeta`): the
 * canonical path under `/blog/`, the share image as its published URL, and an
 * address that names nothing marked not to index.
 */
export const blogRouteMeta = (match: UIMatch, language: AppLanguage): PageMeta => {
    const meta = blogPageMeta(blogPathOf(match.pathname), language);
    if (meta.kind === 'missing') return { index: false };
    const image = meta.image === undefined ? undefined : blogImageUrl(meta.image);
    return {
        ...(meta.title !== undefined && { title: meta.title }),
        ...(meta.description !== undefined && { description: meta.description }),
        kind: meta.kind === 'article' ? 'article' : 'website',
        ...(meta.published !== undefined && { published: meta.published }),
        ...(meta.modified !== undefined && { modified: meta.modified }),
        ...(meta.tags !== undefined && { tags: meta.tags }),
        languages: meta.languages,
        path: meta.path === '' ? '/blog' : `/blog/${meta.path}`,
        ...(image !== undefined && { image, ...(meta.imageAlt !== undefined && { imageAlt: meta.imageAlt }) }),
    };
};

/** **The Blog route's `handle.preload`**: the page's body, so the app replaces a pre-rendered page with its text in place. */
export const blogRoutePreload = (match: UIMatch, language: AppLanguage): Promise<unknown> => preloadBlogDocuments(blogPathOf(match.pathname), language);
