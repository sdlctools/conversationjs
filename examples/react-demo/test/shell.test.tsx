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
    it('has the five menu items, each a path, the current one marked', async () => {
        renderAt('/');
        const menu = await screen.findByRole('navigation', { name: 'Site' });
        const links = within(menu).getAllByRole('link');
        expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
            ['Player', '/'],
            ['Export GIF', '/export'],
            ['Get the code', '/code'],
            ['Blog', '/blog'],
            ['Publish a skill', '/publish-a-skill'],
        ]);
        expect(within(menu).getByRole('link', { name: 'Player' })).toHaveAttribute('aria-current', 'page');
        expect(within(menu).getByRole('link', { name: 'Blog' })).not.toHaveAttribute('aria-current');
    });

    it.each([
        ['/#export', '/export'],
        ['/#code', '/code'],
        ['/#react', '/code'],
    ])('sends the old address %s to %s', async (from, to) => {
        const router = renderAt(from);
        await waitFor(() => expect(router.state.location.pathname).toBe(to));
    });

    it('marks the Blog item under /blog/…', async () => {
        renderAt('/blog/some/article');
        const menu = await screen.findByRole('navigation', { name: 'Site' });
        expect(within(menu).getByRole('link', { name: 'Blog' })).toHaveAttribute('aria-current', 'page');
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
