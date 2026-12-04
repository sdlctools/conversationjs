import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CodePage } from '../src/CodePage';
import { expectNoAxeViolations } from '../src/test/axe';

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

    it("plays the React tab's previews from the page's log, fetching nothing but the sample: the Web Component first", async () => {
        const urls = stubFetch();
        const { container } = render(<CodePage />);
        fireEvent.click(screen.getByRole('tab', { name: 'React' }));
        await waitFor(() => expect(container.querySelector('conversation-player')?.duration).toBeGreaterThan(30_000), { timeout: 5000 });
        fireEvent.click(screen.getByRole('button', { name: 'React component · React 18+' }));
        await waitFor(() => expect(container.querySelector('.cvj-terminal')?.textContent).toContain('Add retries'), { timeout: 5000 });
        expect(urls).toEqual(['/sample-session.jsonl']);
    });

    it('offers React both ways in, the Web Component by default and first, with the React versions each supports', async () => {
        stubFetch();
        const { container } = render(<CodePage />);
        fireEvent.click(screen.getByRole('tab', { name: 'React' }));
        const [first, second] = within(screen.getByRole('group', { name: "React's way in" })).getAllByRole('button');
        expect(first).toHaveAccessibleName('Web Component · React 19+');
        expect(second).toHaveAccessibleName('React component · React 18+');
        const element = first!;
        const component = second!;
        expect(element).toHaveAttribute('aria-pressed', 'true');
        const versions = screen.getByRole('table', { name: 'Which React versions each way in supports' });
        expect(versions.querySelector('tr.is-picked')).toHaveTextContent('@conversationjs/element');
        expect(screen.getByText('SessionReplay.tsx')).toBeInTheDocument();
        expect(screen.getByText('npm install @conversationjs/element')).toBeInTheDocument();
        expect(screen.queryByRole('combobox', { name: 'The log' })).toBeNull();

        // The hook form is the component's: going back to the element goes back to a log file.
        fireEvent.click(component);
        expect(component).toHaveAttribute('aria-pressed', 'true');
        expect(versions.querySelector('tr.is-picked')).toHaveTextContent('@conversationjs/react');
        expect(screen.getByText('npm install @conversationjs/react')).toBeInTheDocument();
        fireEvent.change(screen.getByRole('combobox', { name: 'Form' }), { target: { value: 'hook' } });
        fireEvent.click(element);
        expect(screen.getByRole('combobox', { name: 'Form' })).toHaveValue('player');

        await waitFor(() => expect(container.querySelector('conversation-player')?.duration).toBeGreaterThan(30_000), { timeout: 5000 });
        await expectNoAxeViolations(container);
    });

    it('hides the React switch on the other tabs', () => {
        stubFetch();
        render(<CodePage />);
        expect(screen.queryByRole('group', { name: "React's way in" })).toBeNull();
        fireEvent.click(screen.getByRole('tab', { name: 'Vue' }));
        expect(screen.queryByRole('table', { name: 'Which React versions each way in supports' })).toBeNull();
    });
});
