import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodePage } from '../src/CodePage';

const SAMPLE = readFileSync(resolve(__dirname, '../public/sample-session.jsonl'), 'utf8');

/** fetch, answering the sample log and recording every URL asked for. */
const stubFetch = () => {
    const urls: string[] = [];
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => {
            const url = String(input instanceof Request ? input.url : input);
            urls.push(url);
            return url.endsWith('sample-session.jsonl') ? new Response(SAMPLE) : new Response('not found', { status: 404 });
        }),
    );
    return urls;
};

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('Get the code', () => {
    // A static host (GitHub Pages) answers the code's log path with a 404: the preview must read the page's log, not
    // the network, from its very first run.
    it("plays the HTML tab's preview from the page's log, fetching nothing but the sample", async () => {
        const urls = stubFetch();
        const { container } = render(<CodePage />);
        await waitFor(() => expect(container.querySelector('conversation-player')?.duration).toBeGreaterThan(30_000));
        expect(urls).toEqual(['/sample-session.jsonl']);
    });

    it("plays the React tab's preview from the page's log, fetching nothing but the sample", async () => {
        const urls = stubFetch();
        const { container } = render(<CodePage />);
        fireEvent.click(screen.getByRole('tab', { name: 'React' }));
        await waitFor(() => expect(container.querySelector('.cvj-terminal')?.textContent).toContain('Add retries'), { timeout: 5000 });
        expect(urls).toEqual(['/sample-session.jsonl']);
    });
});
