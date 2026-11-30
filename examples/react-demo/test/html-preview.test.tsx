import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { elementCode } from '@conversationjs/element/code';
import { PreviewBridge } from '../src/react-code/bridge';
import { HtmlPreview } from '../src/react-code/HtmlPreview';
import { PreviewTransport } from '../src/react-code/PreviewTransport';
import { VirtualFiles } from '../src/react-code/runner';

const SAMPLE = readFileSync(resolve(__dirname, '../public/sample-session.jsonl'), 'utf8');
const LOG = '/conversations/0f3c5a2e-7b41-4c9d-9e2a-1d6f8b3c4e51.jsonl';

const files = () => {
    const f = new VirtualFiles();
    f.set(LOG, SAMPLE);
    return f;
};

describe("the code page's HTML preview", () => {
    it("runs the generated HTML with the page's element, src read from the page's log", async () => {
        const html = elementCode({ log: LOG, props: { theme: 'light', autoPlay: false, startAt: 20_000 } }).code;
        const { container } = render(<HtmlPreview html={html} files={files()} delay={0} />);
        const player = container.querySelector('conversation-player')!;
        await waitFor(() => expect(player.position).toBe(20_000));
        expect(player.shadowRoot!.querySelector('.cvj-terminal')).toHaveClass('cvj-theme-light');
        // The CDN script tag is left out: the page has the element.
        expect(container.querySelector('script')).toBeNull();
    });

    it('lets the sidebar drive the element, and resumes a re-run where it was left', async () => {
        const bridge = new PreviewBridge();
        const shared = files();
        const html = (theme: 'dark' | 'light') => elementCode({ log: LOG, props: { theme, autoPlay: false } }).code;
        const { rerender, container } = render(<HtmlPreview html={html('dark')} files={shared} delay={0} bridge={bridge} />);
        await waitFor(() => expect(bridge.current?.duration).toBeGreaterThan(30_000));
        act(() => bridge.current!.seek(20_000));
        expect(bridge.current!.playing).toBe(false);
        rerender(<HtmlPreview html={html('light')} files={shared} delay={0} bridge={bridge} />);
        await waitFor(() => expect(container.querySelector('conversation-player')!.shadowRoot!.querySelector('.cvj-theme-light')).not.toBeNull());
        await waitFor(() => expect(bridge.current?.position).toBe(20_000));
        expect(bridge.current!.playing).toBe(false);
    });
});

describe('the sidebar on the HTML preview', () => {
    it('plays, pauses, seeks and restarts the element from its buttons and slider', async () => {
        const bridge = new PreviewBridge();
        const html = elementCode({ log: LOG, props: { autoPlay: false } }).code;
        const { container } = render(
            <>
                <HtmlPreview html={html} files={files()} delay={0} bridge={bridge} />
                <PreviewTransport bridge={bridge} startAt={0} onStartAt={() => {}} />
            </>,
        );
        const player = container.querySelector('conversation-player')!;
        await waitFor(() => expect(player.duration).toBeGreaterThan(30_000));
        const button = (name: string) => screen.getByRole('button', { name });
        act(() => button('Play').click());
        expect(player.playing).toBe(true);
        act(() => button('Pause').click());
        expect(player.playing).toBe(false);
        act(() => {
            fireEvent.change(screen.getByRole('slider', { name: 'Position in the preview' }), { target: { value: '20000' } });
        });
        expect(player.position).toBe(20_000);
        expect(player.playing).toBe(false);
        act(() => button('Restart').click());
        expect(player.position).toBe(0);
        act(() => button('Skip to the end').click());
        expect(player.position).toBe(player.duration - 1);
    });
});
