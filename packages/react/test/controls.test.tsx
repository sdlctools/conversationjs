import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import axe from 'axe-core';
import { describe, expect, it } from 'vitest';
import { scriptToJsonl, TranscriptPlayer, type TranscriptPlayerControls } from '../src/index';

/** A made-up session: "error" in the prompt, deep in a tool's output (past its first lines), and in the assistant's text. */
const LOG = scriptToJsonl({
    cwd: '/w',
    turns: [
        {
            prompt: 'Run the tests, then fix the error',
            steps: [
                { say: 'Running the tests.' },
                { tool: 'Bash', input: { command: 'npm test' }, result: ['line 1', 'line 2', 'line 3', 'line 4', 'line 5', 'the error is here'].join('\n') },
                { say: 'Found the **error**: a missing await.' },
            ],
        },
    ],
});

const setup = (props: { showControls?: boolean; scrollback?: boolean } = { showControls: true }) => {
    const ref: { current: TranscriptPlayerControls | null } = { current: null };
    const view = render(<TranscriptPlayer ref={ref} source={LOG} autoPlay={false} title="~/w — claude" {...props} />);
    const more = () => screen.getByRole('button', { name: 'Controls' });
    const field = () => screen.getByRole('searchbox', { name: 'Search the session' });
    const type = async (text: string, count: string) => {
        fireEvent.change(field(), { target: { value: text } });
        await waitFor(() => expect(view.container.querySelector('.cvj-controls-count')).toHaveTextContent(count));
    };
    const enter = (shiftKey = false) => fireEvent.keyDown(field(), { key: 'Enter', shiftKey });
    const current = () => view.container.querySelector('.cvj-mark-current');
    return { ...view, ref, more, field, type, enter, current };
};

describe("the player's controls", () => {
    it('are off by default: no ⋯ button, and Ctrl+F is the browser’s', () => {
        const { container } = setup({});
        expect(screen.queryByRole('button', { name: 'Controls' })).toBeNull();
        const event = fireEvent.keyDown(container.querySelector('.cvj-transcript')!, { key: 'f', ctrlKey: true });
        expect(event).toBe(true);
        expect(screen.queryByRole('search')).toBeNull();
    });

    it('open as a bar under the title bar from the ⋯ button beside play/pause, the field focused', async () => {
        const { container, more, field } = setup();
        const buttons = [...container.querySelectorAll('.cvj-actions button')].map((button) => button.getAttribute('aria-label'));
        expect(buttons).toEqual(['Play the session', 'Controls']);
        expect(more()).toHaveAttribute('aria-expanded', 'false');
        fireEvent.click(more());
        expect(more()).toHaveAttribute('aria-expanded', 'true');
        const bar = screen.getByRole('search', { name: 'Search the session' });
        expect(more()).toHaveAttribute('aria-controls', bar.id);
        expect(container.querySelector('.cvj-titlebar')!.nextElementSibling).toBe(bar);
        expect(field()).toHaveFocus();
        const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
        expect(results.violations.map((violation) => violation.id)).toEqual([]);
    });

    it('typing counts the matches in the whole session without moving the playback', async () => {
        const { ref, more, type } = setup();
        fireEvent.click(more());
        await type('error', '3 matches');
        expect(ref.current!.position).toBe(0);
        expect(ref.current!.frame.committedCount).toBe(0);
    });

    it('Enter goes to a match not played yet: it seeks there, pauses, highlights it and says where it is', async () => {
        const { ref, more, type, enter, current } = setup();
        fireEvent.click(more());
        await type('error', '3 matches');
        act(() => enter());
        expect(ref.current!.playing).toBe(false);
        expect(ref.current!.frame.committedCount).toBeGreaterThan(0);
        expect(current()).toHaveTextContent(/^error$/);
        expect(screen.getByRole('status')).toHaveTextContent('1 of 3: Run the tests, then fix the error');
    });

    it('opens a collapsed block to show a match inside it, and wraps around with Shift+Enter', async () => {
        const { container, more, type, enter, current } = setup();
        fireEvent.click(more());
        await type('error', '3 matches');
        act(() => enter());
        act(() => enter());
        await waitFor(() => expect(current()).toBeInTheDocument());
        expect(current()!.closest('.cvj-line')).toHaveTextContent('the error is here');
        expect(container.querySelector('.cvj-expanded')).toHaveTextContent('Bash(npm test)');
        act(() => enter(true));
        act(() => enter(true));
        expect(screen.getByRole('status')).toHaveTextContent(/^3 of 3: /);
    });

    it('reveals the first match of a second search too', async () => {
        const { container, more, type, enter, current } = setup();
        fireEvent.click(more());
        await type('Run the', '1 match');
        act(() => enter());
        expect(current()).toHaveTextContent('Run the');
        await type('the error is', '1 match');
        act(() => enter());
        await waitFor(() => expect(current()).toHaveTextContent('the error is'));
        expect(container.querySelector('.cvj-expanded')).toHaveTextContent('Bash(npm test)');
    });

    it('Messages leaves the tools out; an invalid pattern shows its error', async () => {
        const { more, type } = setup();
        fireEvent.click(more());
        fireEvent.click(screen.getByRole('button', { name: 'Messages' }));
        await type('error', '2 matches');
        fireEvent.click(screen.getByRole('button', { name: 'Regular expression' }));
        await type('error(', 'Invalid');
        expect(screen.getByRole('searchbox')).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByRole('button', { name: 'Next match' })).toBeDisabled();
    });

    it('Escape closes the bar, clears the highlights and gives the focus back to ⋯', async () => {
        const { container, more, type, enter } = setup();
        fireEvent.click(more());
        await type('error', '3 matches');
        act(() => enter());
        expect(container.querySelector('.cvj-mark')).toBeInTheDocument();
        fireEvent.keyDown(screen.getByRole('searchbox'), { key: 'Escape' });
        expect(screen.queryByRole('search')).toBeNull();
        expect(container.querySelector('.cvj-mark')).toBeNull();
        expect(more()).toHaveFocus();
        expect(more()).toHaveAttribute('aria-expanded', 'false');
    });

    it('Ctrl+F (Cmd+F) inside the player opens the search; outside it, nothing happens', () => {
        const { container } = setup();
        const outside = fireEvent.keyDown(document.body, { key: 'f', ctrlKey: true });
        expect(outside).toBe(true);
        expect(screen.queryByRole('search')).toBeNull();
        const inside = fireEvent.keyDown(container.querySelector('.cvj-transcript')!, { key: 'f', metaKey: true });
        expect(inside).toBe(false);
        expect(screen.getByRole('searchbox')).toHaveFocus();
    });
});
