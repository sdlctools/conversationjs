import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { siteRoutes } from '../src/routes';
import { SiteTheme } from '../src/shell/SiteTheme';

const SAMPLE = readFileSync(resolve(__dirname, '../public/sample-session.jsonl'), 'utf8');

beforeEach(() => {
    // The sample log; anything else (the export's fonts, once a redirect opens Export GIF) stays pending: these tests
    // are about the frame, not the pages' own loading.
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
    // Unmount first: a page still mounted (Get the code, after a redirect) would fetch with the real fetch.
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
});

/** The site at an address, as the browser would show it. */
const renderAt = (entry: string) => {
    const router = createMemoryRouter(siteRoutes, { initialEntries: [entry] });
    render(
        <SiteTheme>
            <RouterProvider router={router} />
        </SiteTheme>,
    );
    return router;
};

describe('the site shell', () => {
    it('has the six menu items, each a path, the current one marked, and the blog top right', async () => {
        renderAt('/');
        const menu = await screen.findByRole('navigation', { name: 'Site' });
        const links = within(menu).getAllByRole('link');
        expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
            ['Player', '/'],
            ['Export GIF', '/export'],
            ['Redact', '/redact'],
            ['Get the code', '/code'],
            ['Publish a skill', '/publish-a-skill'],
            ['For agents', '/for-agents'],
        ]);
        expect(within(menu).getByRole('link', { name: 'Player' })).toHaveAttribute('aria-current', 'page');
        const blog = within(screen.getByRole('banner')).getByRole('link', { name: 'Blog' });
        expect(blog).toHaveAttribute('href', '/blog');
        expect(blog).not.toHaveAttribute('aria-current');
        // Beside the colour-scheme switch, before it.
        expect(blog.parentElement).toContainElement(screen.getByRole('button', { name: 'Switch to light' }));
        expect(menu).not.toContainElement(blog);
        // The repository, between the blog and the switch.
        const github = within(screen.getByRole('banner')).getByRole('link', { name: 'conversationjs on GitHub' });
        expect(github).toHaveAttribute('href', 'https://github.com/sdlctools/conversationjs');
        const corner = [...blog.parentElement!.children];
        expect(corner.indexOf(github)).toBe(corner.indexOf(blog) + 1);
        expect(menu).not.toContainElement(github);
    });

    it.each([
        ['/#export', '/export'],
        ['/#code', '/code'],
        ['/#react', '/code'],
    ])('sends the old address %s to %s', async (from, to) => {
        const router = renderAt(from);
        // Under the whole suite's load, the first render can take more than waitFor's default second.
        await waitFor(() => expect(router.state.location.pathname).toBe(to), { timeout: 10_000 });
    });

    it("shows the packages' version after the name, linking to its release notes", async () => {
        renderAt('/');
        const { version } = JSON.parse(readFileSync(resolve(__dirname, '../../../packages/core/package.json'), 'utf8')) as { version: string };
        const tag = await within(screen.getByRole('banner')).findByRole('link', { name: `v${version}: its release notes` });
        expect(tag).toHaveTextContent(`v${version}`);
        expect(tag).toHaveAttribute('href', `https://github.com/sdlctools/conversationjs/releases/tag/v${version}`);
    });

    it('marks the Blog link under /blog/…', async () => {
        renderAt('/blog/some/article');
        const header = await screen.findByRole('banner');
        expect(within(header).getByRole('link', { name: 'Blog' })).toHaveAttribute('aria-current', 'page');
    });

    it('says when an address has no page', async () => {
        renderAt('/no-such-page');
        expect(await screen.findByRole('heading', { name: 'Not found' })).toBeInTheDocument();
    });

    it('switches between dark and light, and the Player follows', async () => {
        renderAt('/');
        const toLight = await screen.findByRole('button', { name: 'Switch to light' });
        expect(screen.getByLabelText('Light theme')).not.toBeChecked();
        toLight.click();
        await waitFor(() => expect(screen.getByLabelText('Light theme')).toBeChecked());
        expect(screen.getByRole('button', { name: 'Switch to dark' })).toBeInTheDocument();
    });
});
