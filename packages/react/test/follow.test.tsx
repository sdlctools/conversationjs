import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render } from '@testing-library/react';
import axe from 'axe-core';
import { useRef } from 'react';
import { describe, expect, it } from 'vitest';
import { frameAt, Terminal, useFollowOutput } from '../src/index';

const SAMPLE = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');

/**
 * A scroll container with the geometry jsdom lacks: `height` px of content
 * in a 100px viewport, scrollTop clamped as a browser clamps it.
 */
const geometry = (element: HTMLElement) => {
    const state = { height: 100, top: 0 };
    const max = () => Math.max(0, state.height - 100);
    Object.defineProperty(element, 'clientHeight', { configurable: true, get: () => 100 });
    Object.defineProperty(element, 'scrollHeight', { configurable: true, get: () => state.height });
    Object.defineProperty(element, 'scrollTop', {
        configurable: true,
        get: () => state.top,
        set: (value: number) => {
            state.top = Math.max(0, Math.min(value, max()));
        },
    });
    return {
        grow: (px: number) => {
            state.height += px;
        },
        /** The reader scrolls to `top` (the scroll event follows, as in a browser). */
        scrollTo: (top: number) => {
            element.scrollTop = top;
            element.dispatchEvent(new Event('scroll'));
        },
        get top() {
            return state.top;
        },
        get bottom() {
            return max();
        },
    };
};

const Log = ({ content, generation = 0 }: { content: number; generation?: number }) => {
    const ref = useRef<HTMLDivElement>(null);
    useFollowOutput(ref, content, { resetKey: generation });
    return <div data-testid="log" ref={ref} />;
};

const setup = () => {
    const view = render(<Log content={0} />);
    const element = view.getByTestId('log');
    const scroll = geometry(element);
    let content = 0;
    /** Output arrives: the content grows and the view re-renders. */
    const output = (px = 50, generation = 0) => {
        scroll.grow(px);
        view.rerender(<Log content={++content} generation={generation} />);
    };
    return { element, scroll, output };
};

describe('scrolling like a terminal', () => {
    it('follows new output while untouched', () => {
        const { scroll, output } = setup();
        output();
        output();
        expect(scroll.top).toBe(scroll.bottom);
        expect(scroll.bottom).toBe(100);
    });

    it('stays where the reader scrolled up to while output keeps arriving', () => {
        const { scroll, output } = setup();
        output(200);
        scroll.scrollTo(40);
        output();
        output();
        expect(scroll.top).toBe(40);
    });

    it('lets go on the first wheel tick up, before any scroll event (output arriving several times a second)', () => {
        const { element, scroll, output } = setup();
        output(200);
        element.dispatchEvent(new WheelEvent('wheel', { deltaY: -3 }));
        // Smooth scrolling has moved only a pixel or two, and its scroll event hasn't fired yet.
        element.scrollTop = scroll.bottom - 2;
        output();
        expect(scroll.top).toBe(198);
    });

    it('lets go on keys that scroll up', () => {
        const { element, scroll, output } = setup();
        output(200);
        element.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageUp' }));
        element.scrollTop = 120;
        output();
        expect(scroll.top).toBe(120);
    });

    it('follows again once the reader is back at the bottom', () => {
        const { scroll, output } = setup();
        output(200);
        scroll.scrollTo(30);
        output();
        scroll.scrollTo(scroll.bottom);
        output();
        expect(scroll.top).toBe(scroll.bottom);
    });

    it('follows again from the bottom when the transcript starts over', () => {
        const { scroll, output } = setup();
        output(200);
        scroll.scrollTo(10);
        output(50, 1);
        expect(scroll.top).toBe(scroll.bottom);
    });
});

describe('the terminal’s scroll area', () => {
    it('is a focusable, labelled region whose moving text is hidden from screen readers', async () => {
        const { container, getByRole } = render(<Terminal frame={frameAt(SAMPLE, 60_000)} />);
        const region = getByRole('region', { name: 'Claude Code session: transcript, scrollable' });
        expect(region).toHaveAttribute('tabindex', '0');
        expect(region.querySelector('.cvj-lines')).toHaveAttribute('aria-hidden', 'true');
        const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
        expect(results.violations.map((violation) => violation.id)).toEqual([]);
    });

    it('is a fixed window, not focusable, with scrollback off', () => {
        const { container, queryByRole } = render(<Terminal frame={frameAt(SAMPLE, 60_000)} scrollback={false} />);
        expect(queryByRole('region')).toBeNull();
        expect(container.querySelector('.cvj-transcript')).toHaveAttribute('aria-hidden', 'true');
        expect(container.querySelector('.cvj-transcript')).not.toHaveAttribute('tabindex');
    });
});
