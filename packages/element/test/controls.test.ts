import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { scriptToJsonl } from '@conversationjs/core';
import type { ConversationPlayerElement } from '../src/index';
import '../src/index';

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

const settle = (ms = 0) => new Promise<void>((done) => setTimeout(done, ms));

const make = async (attributes: Record<string, string> = { 'show-controls': '' }) => {
    const element = document.createElement('conversation-player') as ConversationPlayerElement;
    element.setAttribute('autoplay', 'false');
    for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value);
    element.log = LOG;
    document.body.appendChild(element);
    await settle();
    const root = element.shadowRoot!;
    const more = () => root.querySelector<HTMLButtonElement>('[aria-label="Controls"]');
    const field = () => root.querySelector<HTMLInputElement>('.cvj-controls-field')!;
    const count = () => root.querySelector('.cvj-controls-count')?.textContent;
    const type = async (text: string) => {
        field().value = text;
        field().dispatchEvent(new Event('input', { bubbles: true }));
        await settle(200);
    };
    const enter = (shiftKey = false) => field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey, bubbles: true, cancelable: true }));
    const current = () => root.querySelector('.cvj-mark-current');
    const status = () => root.querySelector('[role="status"]')?.textContent;
    return { element, root, more, field, count, type, enter, current, status };
};

afterEach(() => {
    document.body.replaceChildren();
});

describe('<conversation-player show-controls>', () => {
    it('is off by default: no ⋯ button, and Ctrl+F is the browser’s', async () => {
        const { root, more } = await make({});
        expect(more()).toBeNull();
        const event = new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true, cancelable: true });
        root.querySelector('.cvj-transcript')!.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(false);
        expect(root.querySelector('.cvj-controls')).toBeNull();
    });

    it('opens the bar under the title bar from ⋯, beside play/pause, the field focused', async () => {
        const { root, more, field } = await make();
        expect([...root.querySelectorAll('.cvj-actions button')].map((button) => button.getAttribute('aria-label'))).toEqual(['Play the session', 'Controls']);
        more()!.click();
        const bar = root.querySelector('.cvj-controls')!;
        expect(root.querySelector('.cvj-titlebar')!.nextElementSibling).toBe(bar);
        expect(more()).toHaveAttribute('aria-expanded', 'true');
        expect(more()).toHaveAttribute('aria-controls', bar.id);
        expect(root.activeElement).toBe(field());
        const results = await axe.run(root.querySelector('.cvj-terminal')!, { rules: { 'color-contrast': { enabled: false } } });
        expect(results.violations.map((violation) => violation.id)).toEqual([]);
    });

    it('counts while typing without moving the playback; Enter seeks to a match not played yet, pauses and highlights it', async () => {
        const { element, more, type, enter, count, current, status } = await make();
        more()!.click();
        await type('error');
        expect(count()).toBe('3 matches');
        expect(element.position).toBe(0);
        enter();
        expect(element.playing).toBe(false);
        expect(element.position).toBeGreaterThan(0);
        expect(current()).toHaveTextContent(/^error$/);
        expect(status()).toBe('1 of 3: Run the tests, then fix the error');
    });

    it('opens a collapsed block for a match inside it, and wraps with Shift+Enter', async () => {
        const { root, more, type, enter, current, status } = await make();
        more()!.click();
        await type('error');
        enter();
        enter();
        expect(current()!.closest('.cvj-line')).toHaveTextContent('the error is here');
        expect(root.querySelector('.cvj-expanded')).toHaveTextContent('Bash(npm test)');
        enter(true);
        enter(true);
        expect(status()).toMatch(/^3 of 3: /);
    });

    it('reveals the first match of a second search too', async () => {
        const { root, more, type, enter, current, count } = await make();
        more()!.click();
        await type('Run the');
        expect(count()).toBe('1 match');
        enter();
        expect(current()).toHaveTextContent('Run the');
        await type('the error is');
        enter();
        expect(current()).toHaveTextContent('the error is');
        expect(root.querySelector('.cvj-expanded')).toHaveTextContent('Bash(npm test)');
    });

    it('Messages leaves the tools out; an invalid pattern shows its error', async () => {
        const { root, more, type, count, field } = await make();
        more()!.click();
        root.querySelector<HTMLButtonElement>('.cvj-controls-group button')!.click();
        await type('error');
        expect(count()).toBe('2 matches');
        root.querySelector<HTMLButtonElement>('[aria-label="Regular expression"]')!.click();
        await type('error(');
        expect(count()).toMatch(/Invalid/);
        expect(field()).toHaveAttribute('aria-invalid', 'true');
        expect(root.querySelector('[aria-label="Next match"]')).toBeDisabled();
    });

    it('Escape closes the bar, clears the highlights and gives the focus back to ⋯', async () => {
        const { root, more, type, enter, field } = await make();
        more()!.click();
        await type('error');
        enter();
        expect(root.querySelector('.cvj-mark')).not.toBeNull();
        field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        expect(root.querySelector('.cvj-controls')).toBeNull();
        expect(root.querySelector('.cvj-mark')).toBeNull();
        expect(root.activeElement).toBe(more());
        expect(more()).toHaveAttribute('aria-expanded', 'false');
    });

    it('Ctrl+F (Cmd+F) inside the player opens the search', async () => {
        const { root, field } = await make();
        const event = new KeyboardEvent('keydown', { key: 'f', metaKey: true, bubbles: true, cancelable: true });
        root.querySelector('.cvj-transcript')!.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        expect(root.activeElement).toBe(field());
    });
});
