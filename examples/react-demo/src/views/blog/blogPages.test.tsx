import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, screen, waitFor } from '@testing-library/react';

import { expectNoAxeViolations, PAGE_STRUCTURE_RULES } from '../../test/axe';
import { renderApp } from '../../test/renderApp';

/*
  The blog's pages, whole: the real routes inside the real site, its header and menu, one `h1`, an outline that never
  skips a level (an article's document starts at `##` under the screen's `h1`), and axe's page-structure rules. Idea
  from the chess app's `pageOutline.test.tsx`, by way of the boilerplate.
*/

vi.mock('mermaid', () => ({
    default: {
        initialize: vi.fn(),
        parse: vi.fn(async () => ({ diagramType: 'flowchart-v2' })),
        render: vi.fn(async () => ({ svg: '<svg data-drawn="yes"></svg>' })),
    },
}));

const SAMPLE = readFileSync(resolve(__dirname, '../../../public/sample-session.jsonl'), 'utf8');

beforeEach(() => {
    // What index.html gives a browser, and jsdom starts without: the language and the title (each page's own title is
    // the head's, CVJ-70).
    document.documentElement.lang = 'en';
    document.title = 'conversationjs — Claude Code sessions, replayed';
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
});

/** The page's headings, in document order, as `h<level> <name>`. */
const outline = () => screen.getAllByRole('heading').map((heading) => `h${heading.tagName.slice(1)} ${heading.textContent?.trim()}`);

/** Every step deeper than one level below the heading before it (h1 → h3 skips). */
const skips = (levels: readonly number[]) =>
    levels.flatMap((level, index) => (index > 0 && level > levels[index - 1]! + 1 ? [`h${levels[index - 1]} → h${level}`] : []));

describe("the blog's pages, whole", () => {
    it.each([
        ['/blog', 'Blog', undefined],
        ['/blog/writing-an-article', 'Writing an article', undefined],
        ['/blog/writing-an-article/guide', 'The author guide', '1. The file'],
        ['/blog/writing-an-article/agent-guide', 'Writing articles: a playbook for coding agents', '1. Files and addresses'],
        ['/blog/writing-an-article/a-draft', 'A draft', 'Not in the build'],
        ['/blog/inside-conversationjs', 'Inside conversationjs', undefined],
        ['/blog/inside-conversationjs/gif-export', 'From a Claude Code session to a GIF', 'Why a GIF'],
        ['/publish-a-skill', 'Publish a skill', 'What you get'],
        ['/for-agents', 'For agents', 'The rules, for every recipe'],
    ] as const)(
        "%s has one h1, “%s”, an outline with no skipped level, and passes axe's page rules",
        async (path, h1, firstSection) => {
            renderApp(path);
            // The blog's route is a lazy chunk: the first test of a run waits for it to be transformed, under the whole suite's load.
            await waitFor(
                () => {
                    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
                    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(h1);
                },
                { timeout: 10_000 },
            );
            // An article's document is a lazy chunk: wait for its first section.
            if (firstSection !== undefined)
                expect(await screen.findByRole('heading', { level: 2, name: firstSection }, { timeout: 10_000 })).toBeInTheDocument();
            expect(screen.getAllByRole('main')).toHaveLength(1);
            const levels = screen.getAllByRole('heading').map((heading) => Number(heading.tagName.slice(1)));
            expect(skips(levels), outline().join('\n')).toEqual([]);
            await expectNoAxeViolations(document.documentElement, { enable: PAGE_STRUCTURE_RULES });
        },
        30000,
    );
});
