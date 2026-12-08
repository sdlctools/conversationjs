import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ConversationPlayerElement } from '@conversationjs/element/class';
import { CodePage } from '../src/CodePage';
import { expectNoAxeViolations } from '../src/test/axe';

const SAMPLE = readFileSync(resolve(__dirname, '../public/sample-session.jsonl'), 'utf8');
// The id the code names the sample by.
const UUID = /"sessionId":"([^"]+)"/.exec(SAMPLE)![1]!;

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

/** The editor's text, as CodeMirror shows it. */
const editorText = (container: HTMLElement) => container.querySelector('.cm-content')?.textContent ?? '';

/** The preview's element, if it shows one. */
const playerOf = (container: HTMLElement) => container.querySelector('.code-preview conversation-player') as ConversationPlayerElement | null;

const liveLink = () => new URL(screen.getByRole('link', { name: 'Live preview' }).getAttribute('href')!);

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('Get the code', () => {
    // A static host (GitHub Pages) answers the code's log path with a 404: the preview must play the page's log, not
    // the network's.
    it("plays the HTML tab's preview from the page's log, fetching nothing but the sample", async () => {
        const urls = stubFetch();
        const { container } = render(<CodePage />);
        await waitFor(() => expect(playerOf(container)?.duration).toBeGreaterThan(30_000));
        expect(urls).toEqual(['/sample-session.jsonl']);
    });

    it("plays React's previews from the page's log: the Web Component first, then the component", async () => {
        const urls = stubFetch();
        const { container } = render(<CodePage />);
        fireEvent.click(screen.getByRole('tab', { name: 'React' }));
        await waitFor(() => expect(playerOf(container)?.duration).toBeGreaterThan(30_000));
        fireEvent.click(screen.getByRole('button', { name: 'React component · React 18+' }));
        await waitFor(() => expect(container.querySelector('.cvj-terminal')?.textContent).toContain('Add retries'), { timeout: 5000 });
        expect(playerOf(container)).toBeNull();
        expect(urls).toEqual(['/sample-session.jsonl']);
    });

    it('draws the element with the attributes the code writes, and follows the options', async () => {
        stubFetch();
        const { container } = render(<CodePage />);
        await waitFor(() => expect(playerOf(container)?.duration).toBeGreaterThan(30_000));
        fireEvent.change(screen.getByRole('combobox', { name: 'Theme' }), { target: { value: 'light' } });
        fireEvent.click(screen.getByRole('checkbox', { name: 'Loop' }));
        fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: '~/app' } });
        const code = new DOMParser().parseFromString(editorText(container), 'text/html').querySelector('conversation-player')!;
        const written = [...code.attributes].map((a) => [a.name, a.value]).filter(([name]) => name !== 'src');
        await waitFor(() => expect([...playerOf(container)!.attributes].map((a) => [a.name, a.value])).toEqual(written));
        expect(written).toEqual([
            ['window-title', '~/app'],
            ['theme', 'light'],
            ['loop', ''],
        ]);
    });

    it('drives the preview from the sidebar, resumes it after an option, and writes Start here into the code', async () => {
        stubFetch();
        const { container } = render(<CodePage />);
        fireEvent.click(screen.getByRole('checkbox', { name: 'Play at once' }));
        await waitFor(() => expect(playerOf(container)?.duration).toBeGreaterThan(30_000));
        act(() => {
            fireEvent.change(screen.getByRole('slider', { name: 'Position in the preview' }), { target: { value: '20000' } });
        });
        expect(playerOf(container)!.position).toBe(20_000);
        fireEvent.change(screen.getByRole('combobox', { name: 'Theme' }), { target: { value: 'light' } });
        await waitFor(() => expect(playerOf(container)!.getAttribute('theme')).toBe('light'));
        await waitFor(() => expect(playerOf(container)!.position).toBe(20_000));
        expect(playerOf(container)!.playing).toBe(false);
        fireEvent.click(screen.getByRole('button', { name: 'Start here' }));
        expect(editorText(container)).toContain('start-at="20000"');
        expect(liveLink().searchParams.get('startAt')).toBe('20000');
    });

    it('links to the live code preview with the options, never the code', async () => {
        stubFetch();
        const { container } = render(<CodePage />);
        await waitFor(() => expect(editorText(container)).toContain(UUID));
        const link = screen.getByRole('link', { name: 'Live preview' });
        expect(link).toHaveAttribute('target', '_blank');
        expect(liveLink().href).toBe('https://play.conversationjs.dev/');

        fireEvent.click(screen.getByRole('tab', { name: 'React' }));
        fireEvent.click(screen.getByRole('button', { name: 'React component · React 18+' }));
        fireEvent.change(screen.getByRole('combobox', { name: 'Theme' }), { target: { value: 'light' } });
        fireEvent.change(screen.getByRole('textbox', { name: 'Title' }), { target: { value: '~/app — claude' } });
        expect(liveLink().origin).toBe('https://play.conversationjs.dev');
        expect([...liveLink().searchParams]).toEqual([
            ['framework', 'react'],
            ['with', 'component'],
            ['title', '~/app — claude'],
            ['theme', 'light'],
        ]);
        // The code itself never travels.
        expect(liveLink().search).not.toContain('import');
    });

    it('lets every framework be edited: the edits are what Copy and Download take', () => {
        stubFetch();
        const { container } = render(<CodePage />);
        for (const name of ['HTML', 'React', 'Vue', 'Angular', 'Svelte']) {
            fireEvent.click(screen.getByRole('tab', { name }));
            expect(container.querySelector('.cm-content'), name).toHaveAttribute('contenteditable', 'true');
        }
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

        await waitFor(() => expect(playerOf(container)?.duration).toBeGreaterThan(30_000));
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
