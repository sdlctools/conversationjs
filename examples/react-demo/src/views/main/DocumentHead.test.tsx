import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';

import { renderApp } from '../../test/renderApp';
import { en } from '../../locales/en';

/*
  The document's head, as the layout renders it (`DocumentHead.tsx`, React 19 hoisting each tag into `<head>`): what
  every page gets, what a route's `handle` adds (a page's name and description, the blog's and an app page's meta),
  with and without the site's address (`VITE_SITE_URL`).
*/

vi.mock('mermaid', () => ({
    default: { initialize: vi.fn(), parse: vi.fn(async () => ({})), render: vi.fn(async () => ({ svg: '<svg></svg>' })) },
}));

const SAMPLE = readFileSync(resolve(__dirname, '../../../public/sample-session.jsonl'), 'utf8');

beforeEach(() => {
    // The pages' own fetches: the sample log; anything else (the export's fonts) stays pending.
    vi.stubGlobal(
        'fetch',
        vi.fn((input: RequestInfo | URL) =>
            String(input instanceof Request ? input.url : input).endsWith('sample-session.jsonl')
                ? Promise.resolve(new Response(SAMPLE))
                : new Promise(() => {}),
        ),
    );
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
});

const content = (selector: string): string | null | undefined => document.head.querySelector<HTMLMetaElement>(selector)?.content;
const all = (selector: string): string[] => [...document.head.querySelectorAll<HTMLMetaElement>(selector)].map((tag) => tag.content);

describe("the document's head", () => {
    it("gives the front page the site's name and description, and the player's words as its title", async () => {
        renderApp('/');
        await waitFor(() => expect(document.title).toBe('Claude Code sessions, replayed — conversationjs'));
        expect(document.head.querySelectorAll('title')).toHaveLength(1);
        expect(content('meta[name="description"]')).toBe(en.app.description);
        expect(content('meta[property="og:type"]')).toBe('website');
        expect(content('meta[property="og:title"]')).toBe('conversationjs');
        expect(content('meta[property="og:site_name"]')).toBe('conversationjs');
        expect(content('meta[property="og:locale"]')).toBe('en_US');
        expect(content('meta[name="twitter:card"]')).toBe('summary');
        // No site address in the tests: nothing absolute.
        expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
        expect(document.head.querySelector('meta[property="og:image"]')).toBeNull();
    });

    it('gives a page its own name and description, and heads it with a hidden h1 where it has none', async () => {
        renderApp('/code');
        await waitFor(() => expect(document.title).toBe('Get the code — conversationjs'));
        expect(content('meta[name="description"]')).toBe(en.descriptions.code);
        expect(content('meta[property="og:title"]')).toBe('Get the code');
        expect(screen.getByRole('heading', { level: 1, name: 'Get the code' })).toHaveAttribute('data-shell-heading', '');
    });

    it("with VITE_SITE_URL, writes the canonical and the site's share image, absolute", async () => {
        vi.stubEnv('VITE_SITE_URL', 'https://example.org');
        renderApp('/export');
        await waitFor(() => expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://example.org/export/'));
        expect(document.head.querySelectorAll('link[rel="alternate"]')).toHaveLength(0);
        expect(content('meta[property="og:url"]')).toBe('https://example.org/export/');
        expect(content('meta[property="og:image"]')).toMatch(/^https:\/\/example\.org\/.*default.*\.png(\?.*)?$/);
        expect(content('meta[property="og:image:alt"]')).toBe(en.app.shareImageAlt);
        expect(content('meta[name="twitter:card"]')).toBe('summary_large_image');
    });

    it('describes a blog article from its frontmatter: title, description, dates and tags', async () => {
        vi.stubEnv('VITE_SITE_URL', 'https://example.org');
        renderApp('/blog/writing-an-article/agent-guide');
        await waitFor(() => expect(document.title).toBe('Writing articles: a playbook for coding agents — Blog — conversationjs'), { timeout: 10_000 });
        expect(content('meta[name="description"]')).toMatch(/^A technical reference for coding agents/);
        expect(content('meta[property="og:type"]')).toBe('article');
        expect(content('meta[property="og:title"]')).toBe('Writing articles: a playbook for coding agents');
        expect(content('meta[property="article:published_time"]')).toBe('2026-12-04');
        expect(all('meta[property="article:tag"]')).toEqual(['agent', 'mdx', 'blog', 'guide']);
        expect(document.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://example.org/blog/writing-an-article/agent-guide/');
    });

    it("describes an app page from its frontmatter, and the page's own h1 stands alone", async () => {
        renderApp('/publish-a-skill');
        await waitFor(() => expect(document.title).toBe('Publish a skill — conversationjs'), { timeout: 10_000 });
        expect(content('meta[name="description"]')).toBe('A landing page for your Claude Code skill, with a real conversation where Claude uses it.');
        await waitFor(() => expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1));
    });

    it.each(['/no-such-page', '/blog/no-such-article'])('marks %s, which names nothing, not to index', async (path) => {
        vi.stubEnv('VITE_SITE_URL', 'https://example.org');
        renderApp(path);
        await waitFor(() => expect(content('meta[name="robots"]')).toBe('noindex'), { timeout: 10_000 });
        expect(document.head.querySelector('link[rel="canonical"]')).toBeNull();
    });
});
