import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

import { SiteTheme } from '../../shell/SiteTheme';
import ArticleBody from './ArticleBody';
import { preloadBlogDocuments } from './articles';

/*
  An article's body loaded ahead of its render (`preloadBlogDocuments`, the blog route's `handle.preload`) renders at
  once, with no "Loading…": what lets the app replace a page the build rendered ahead of time with no frame between the
  two (`src/main.tsx`).
*/

const renderBody = (path: string) =>
    render(
        <SiteTheme>
            <MemoryRouter>
                <ArticleBody path={path} language="en" />
            </MemoryRouter>
        </SiteTheme>,
    );

describe("an article's body, preloaded", () => {
    it('renders in the first commit, with no loading state', async () => {
        await preloadBlogDocuments('writing-an-article/agent-guide', 'en');
        renderBody('writing-an-article/agent-guide');
        // Synchronously after render: no `findBy`, no waiting.
        expect(screen.getByRole('heading', { level: 2, name: '1. Files and addresses' })).toBeInTheDocument();
        expect(screen.queryByRole('status')).toBeNull();
    });

    it('is a no-op for a path with no body', async () => {
        await expect(preloadBlogDocuments('no-such-article', 'en')).resolves.toEqual([undefined, undefined]);
    });
});
