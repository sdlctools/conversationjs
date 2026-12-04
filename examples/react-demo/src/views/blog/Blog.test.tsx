import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';

import { SiteTheme } from '../../shell/SiteTheme';
import { expectNoAxeViolations } from '../../test/axe';
import { renderApp } from '../../test/renderApp';
import BlogArticle from './BlogArticle';
import BlogIndex, { VIEW_KEY } from './BlogIndex';

/* The blog's screens over its shipped articles (`articles/`): the index as a list and as cards, an article and its sections, its embeds, the one route, and an app page. */

vi.mock('mermaid', () => ({
    default: {
        initialize: vi.fn(),
        parse: vi.fn(async () => ({ diagramType: 'flowchart-v2' })),
        render: vi.fn(async () => ({ svg: '<svg data-drawn="yes"></svg>' })),
    },
}));

const SAMPLE = readFileSync(resolve(__dirname, '../../../public/sample-session.jsonl'), 'utf8');

beforeEach(() => {
    // The guide's `<Conversation src="/sample-session.jsonl" />` reads the site's sample log.
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) =>
            String(input instanceof Request ? input.url : input).endsWith('sample-session.jsonl') ? new Response(SAMPLE) : new Response('', { status: 404 }),
        ),
    );
});

afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    localStorage.clear();
});

const renderAt = (path: string, which: 'index' | 'article') =>
    render(
        <SiteTheme>
            <MemoryRouter initialEntries={[path]}>{which === 'index' ? <BlogIndex /> : <BlogArticle />}</MemoryRouter>
        </SiteTheme>,
    );

const GUIDE = '/blog/writing-an-article/guide';
const AGENT_GUIDE = '/blog/writing-an-article/agent-guide';
const DRAFT = '/blog/writing-an-article/a-draft';

describe("the blog's index", () => {
    it('is its introduction, then its folders as cards', async () => {
        renderAt('/blog?view=cards', 'index');
        expect(screen.getByRole('heading', { level: 1, name: 'Blog' })).toBeInTheDocument();
        expect(await screen.findByText(/Articles about conversationjs and about publishing Claude Code sessions/)).toBeInTheDocument();
        const folders = within(screen.getByTestId('blog-folders')).getAllByRole('link');
        expect(folders.map((c) => c.getAttribute('href'))).toEqual(['/blog/inside-conversationjs', '/blog/writing-an-article']);
        expect(screen.getByRole('link', { name: 'Open Writing an article' })).toHaveAttribute('href', '/blog/writing-an-article');
        expect(screen.getByTestId('blog-draft-writing-an-article')).toHaveTextContent('Draft');
        expect(screen.queryByTestId('blog-draft-inside-conversationjs')).not.toBeInTheDocument();
    });

    it('opens a folder: the trail back and its articles, the drafts marked', () => {
        renderAt('/blog/writing-an-article?view=cards', 'index');
        expect(screen.getByRole('heading', { level: 1, name: 'Writing an article' })).toBeInTheDocument();
        // A draft folder: its own page marked, and every article in it.
        expect(screen.getByTestId('blog-index-draft')).toHaveTextContent('Draft');
        expect(screen.getByTestId(`blog-draft-${GUIDE.slice('/blog/'.length)}`)).toHaveTextContent('Draft');
        expect(within(screen.getByTestId('blog-index-crumbs')).getByRole('link', { name: 'Blog' })).toHaveAttribute('href', '/blog');
        const cards = within(screen.getByTestId('blog-articles')).getAllByRole('link');
        expect(cards.map((c) => c.getAttribute('href'))).toEqual([GUIDE, AGENT_GUIDE, DRAFT]);
        expect(screen.getByTestId(`blog-draft-${DRAFT.slice('/blog/'.length)}`)).toHaveTextContent('Draft');
    });
});

describe("the blog's list", () => {
    const table = () => screen.getByRole('table', { name: 'Every folder and article' });
    const links = () =>
        within(table())
            .getAllByRole('link')
            .map((a) => a.getAttribute('href'));

    it('opens as the list: every folder and article under the page, folders open, each name a link', async () => {
        const { container } = renderAt('/blog', 'index');
        expect(screen.queryByTestId('blog-folders')).not.toBeInTheDocument();
        expect(within(table()).getByRole('button', { name: 'Collapse Writing an article' })).toHaveAttribute('aria-expanded', 'true');
        expect(within(table()).getByRole('link', { name: 'Open Writing an article' })).toHaveAttribute('href', '/blog/writing-an-article');
        expect(links()).toEqual(expect.arrayContaining([GUIDE, AGENT_GUIDE, DRAFT, '/blog/writing-an-article']));
        await expectNoAxeViolations(container);
    });

    it('closes and opens a folder by its arrow or its row, and all of them at once', async () => {
        const user = userEvent.setup();
        renderAt('/blog', 'index');
        await user.click(within(table()).getByRole('button', { name: 'Collapse Writing an article' }));
        expect(links()).not.toContain(GUIDE);
        // a click on the folder's row, off its name's link
        await user.click(within(table()).getByRole('link', { name: 'Open Writing an article' }).closest('tr')!.querySelectorAll('td')[2]!);
        expect(links()).toContain(GUIDE);
        await user.click(screen.getByRole('button', { name: 'Collapse all' }));
        expect(links()).not.toContain(GUIDE);
        await user.click(screen.getByRole('button', { name: 'Expand all' }));
        expect(links()).toContain(GUIDE);
    });

    it('searches, opening the folders it finds in', async () => {
        const user = userEvent.setup();
        renderAt('/blog', 'index');
        await user.click(screen.getByRole('button', { name: 'Collapse all' }));
        // Only the author guide's summary speaks of "a playing session".
        await user.type(screen.getByRole('searchbox', { name: 'Search the articles' }), 'playing session');
        await waitFor(() => expect(links()).toContain(GUIDE));
        expect(links()).not.toContain(AGENT_GUIDE);
        expect(screen.getByRole('button', { name: 'Collapse all' })).toBeDisabled();
        await user.clear(screen.getByRole('searchbox', { name: 'Search the articles' }));
        await user.type(screen.getByRole('searchbox', { name: 'Search the articles' }), 'no such words');
        expect(await within(table()).findByText('No article matches the search')).toBeInTheDocument();
    });

    it("lists only what is under a folder's page", () => {
        renderAt('/blog/writing-an-article', 'index');
        expect([...links()].sort()).toEqual([AGENT_GUIDE, DRAFT, GUIDE].sort());
    });

    it('switches to the cards and remembers it', async () => {
        const user = userEvent.setup();
        const { unmount } = renderAt('/blog', 'index');
        await user.click(screen.getByRole('button', { name: 'Cards' }));
        expect(screen.getByTestId('blog-folders')).toBeInTheDocument();
        expect(localStorage.getItem(VIEW_KEY)).toBe('cards');
        unmount();
        renderAt('/blog', 'index');
        expect(screen.getByTestId('blog-folders')).toBeInTheDocument();
        expect(screen.queryByRole('table')).not.toBeInTheDocument();
    });
});

describe('a blog article', () => {
    it('is its title as h1 and its dates, then its document: prose, tables, code, inline code and the embeds', async () => {
        const { container } = renderAt(GUIDE, 'article');
        expect(screen.getByRole('heading', { level: 1, name: 'The author guide' })).toBeInTheDocument();
        expect(screen.getByTestId('article-dates')).toHaveTextContent('Published Dec 4, 2026');
        expect(await screen.findByRole('heading', { level: 2, name: '2. The frontmatter' })).toBeInTheDocument();
        expect(screen.getAllByRole('table').length).toBeGreaterThanOrEqual(2);
        expect(container.querySelector('pre')).toHaveTextContent('title: My topic');
        expect(screen.getAllByText('src/views/blog/mdxComponents.tsx')[0]!.tagName).toBe('CODE');
        // `<NavCards folder="writing-an-article" />`, live.
        expect(within(screen.getByTestId('blog-nav-cards')).getByRole('link', { name: /a playbook for coding agents/ })).toHaveAttribute('href', AGENT_GUIDE);
        await expectNoAxeViolations(container);
    });

    it('plays a session where it says <Conversation>', async () => {
        renderAt(GUIDE, 'article');
        const conversation = await screen.findByTestId('article-conversation');
        expect(within(conversation).getByText('~/stepline — claude')).toBeInTheDocument();
        await waitFor(() => expect(fetch).toHaveBeenCalledWith('/sample-session.jsonl', expect.anything()));
        expect(within(conversation).getByRole('button', { name: /pause|play/i })).toBeInTheDocument();
    });

    it('embeds an image beside it, named, with its caption, and draws a mermaid fence as a diagram', async () => {
        renderAt(GUIDE, 'article');
        const picture = await screen.findByRole('img', { name: /conversationjs's player: a dark terminal window/ });
        expect(picture.getAttribute('src')).toMatch(/the-player.*\.png/);
        expect(screen.getByTestId('article-image-caption')).toHaveTextContent('An image beside the article, at 60% of the column, rounded and bordered.');
        await waitFor(() => expect(screen.getByTestId('article-diagram')).toHaveAttribute('data-state', 'rendered'));
        expect(screen.getByRole('img', { name: 'Recording, masking, publishing' })).toBeInTheDocument();
        // A link into the site, written from the root, goes through the router.
        expect(screen.getByRole('link', { name: 'Publish a skill' })).toHaveAttribute('href', '/publish-a-skill');
    });

    it('shows its sections in a drawer', async () => {
        Element.prototype.scrollIntoView = vi.fn();
        const user = userEvent.setup();
        renderAt(GUIDE, 'article');
        const drawer = await screen.findByTestId('blog-article-sections');
        expect(await screen.findByTestId('blog-sections-toggle')).toHaveAttribute('aria-expanded', 'true');
        expect(await within(drawer).findByRole('button', { name: '6. Images' })).toBeInTheDocument();
        // The heading got an anchor id, and picking the row scrolls to it.
        await user.click(within(drawer).getByRole('button', { name: '6. Images' }));
        expect(screen.getByRole('heading', { level: 2, name: '6. Images' }).id).toBe('6-images');
        expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
        // The toggle closes and reopens it.
        await user.click(screen.getByTestId('blog-sections-toggle'));
        expect(screen.getByTestId('blog-sections-toggle')).toHaveAttribute('aria-expanded', 'false');
        await user.click(screen.getByTestId('blog-sections-toggle'));
        expect(screen.getByTestId('blog-sections-toggle')).toHaveAttribute('aria-expanded', 'true');
    });

    it('marks a draft', async () => {
        renderAt(DRAFT, 'article');
        expect(screen.getByRole('heading', { level: 1, name: 'A draft' })).toBeInTheDocument();
        expect(screen.getByTestId('article-draft')).toHaveTextContent('Draft');
        expect(await screen.findByText(/This page is unfinished on purpose/)).toBeInTheDocument();
    });

    it('says so for an address that names no article, with no sections drawer', () => {
        renderAt('/blog/writing-an-article/nowhere', 'article');
        expect(screen.getByTestId('blog-article-missing')).toHaveTextContent('There is no article at this address.');
        expect(screen.queryByTestId('blog-sections-toggle')).not.toBeInTheDocument();
    });
});

describe("the blog's one route, in the site", () => {
    it('serves a folder, an article and an old address from the same splat, the menu marking the blog', async () => {
        const { router } = renderApp('/blog/writing-an-article');
        expect(await screen.findByTestId('blog-index', {}, { timeout: 10_000 })).toBeInTheDocument();
        expect(within(screen.getByRole('banner')).getByRole('link', { name: 'Blog' })).toHaveAttribute('aria-current', 'page');
        await router.navigate(GUIDE);
        expect(await screen.findByRole('heading', { level: 1, name: 'The author guide' })).toBeInTheDocument();
        await router.navigate('/blog/writing-an-article/draft?x=1#top');
        await waitFor(() => expect(router.state.location.pathname).toBe(DRAFT));
        expect(router.state.location.search).toBe('?x=1');
    });

    it('shows a missing page as not found', async () => {
        renderApp('/blog/nowhere');
        expect(await screen.findByTestId('blog-article-missing')).toBeInTheDocument();
    });
});

describe('a page of the site written in MDX', () => {
    it('is Publish a skill, at its own address: its title as h1, its summary, its document', async () => {
        renderApp('/publish-a-skill');
        // The page itself: until its lazy chunk is in, the layout's hidden h1 holds the title.
        const page = await screen.findByTestId('app-page-publish-a-skill', {}, { timeout: 10_000 });
        expect(screen.getByRole('heading', { level: 1, name: 'Publish a skill' })).not.toHaveAttribute('data-shell-heading');
        expect(page).toHaveTextContent('A landing page for your Claude Code skill');
        expect(await screen.findByTestId('article-body')).toBeInTheDocument();
        expect(within(screen.getByRole('navigation', { name: 'Site' })).getByRole('link', { name: 'Publish a skill' })).toHaveAttribute('aria-current', 'page');
    });
});

describe('For agents', () => {
    it("is a page of recipes, its links to the site's files plain links rather than routes", async () => {
        renderApp('/for-agents');
        const page = await screen.findByTestId('app-page-for-agents', {}, { timeout: 10_000 });
        expect(screen.getByRole('heading', { level: 1, name: 'For agents' })).toBeInTheDocument();
        expect(await within(page).findByRole('heading', { level: 2, name: '1. A player on a web page' })).toBeInTheDocument();
        // A file the site serves (no route): a plain link, which the router would have marked data-discover.
        const markdown = within(page).getByRole('link', { name: '/for-agents.md' });
        expect(markdown).toHaveAttribute('href', '/for-agents.md');
        expect(markdown).not.toHaveAttribute('data-discover');
        // A page of the site: through the router.
        expect(within(page).getByRole('link', { name: 'Get the code' })).toHaveAttribute('data-discover', 'true');
    });
});
