import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Frame } from '@conversationjs/core';
import { Terminal } from '../src';

const frame: Frame = {
    committed: [
        { kind: 'text', first: true, spans: [{ text: 'مرحبا بالعالم' }] },
        { kind: 'text', first: true, spans: [{ text: 'Hello' }] },
    ],
    committedCount: 2,
    transient: [],
    status: { kind: 'idle' },
    input: '',
    cursor: false,
    blinkOn: true,
    tokens: undefined,
    key: 'k',
};
const screen = (c: HTMLElement) => c.querySelector('.cvj-screen')!;
const lines = (c: HTMLElement) => [...c.querySelectorAll('.cvj-lines > .cvj-line')];

describe('Terminal dir', () => {
    it('is left to right by default, as before', () => {
        const { container } = render(<Terminal frame={frame} />);
        expect(screen(container).getAttribute('dir')).toBe('ltr');
        expect(lines(container).every((l) => !l.hasAttribute('dir'))).toBe(true);
    });
    it("'rtl' turns the whole screen right to left", () => {
        const { container } = render(<Terminal frame={frame} dir="rtl" />);
        expect(screen(container).getAttribute('dir')).toBe('rtl');
        // The window's title stays left to right.
        expect(container.querySelector('.cvj-title')?.getAttribute('dir') ?? 'ltr').toBe('ltr');
    });
    it("'auto' decides line by line; the screen, and so the status line and counter, stay left to right", () => {
        const { container } = render(<Terminal frame={frame} dir="auto" />);
        expect(screen(container).getAttribute('dir')).toBe('ltr');
        expect(lines(container).map((l) => l.getAttribute('dir'))).toEqual(['auto', 'auto']);
        expect(container.querySelector('.cvj-prompt')!.getAttribute('dir')).toBe('auto');
    });
});
