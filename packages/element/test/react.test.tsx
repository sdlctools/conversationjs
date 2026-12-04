// The react package's setup (jest-dom's matchers, matchMedia, cleanup).
import '../../react/test/setup';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ConversationPlayerElement } from '../src/react';

/*
  <conversation-player> in React 19, typed by @conversationjs/element/react (docs/design/react-element.md): React sets
  a property where the element has one and an attribute otherwise, attaches the element's events under their own
  names, and sets a dropped prop's property to undefined, which puts the element back to its default. This file is
  also the declaration's type test: it is type-checked with the package.
*/

const SAMPLE = readFileSync(resolve(__dirname, '../../../fixtures/sample-session.jsonl'), 'utf8');

const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 0)));

describe('<conversation-player> in React 19', () => {
    it('takes properties, attributes and the "false" of an attribute that is on by default', async () => {
        const { container } = render(
            <conversation-player log={SAMPLE} rows={12} loop autoplay={false} window-title="~/app — claude" show-thinking chrome="false" theme="light" />,
        );
        await settle();
        const element = container.querySelector('conversation-player')!;
        expect(element).toBeInstanceOf(ConversationPlayerElement);
        expect([element.rows, element.loop, element.autoplay, element.theme, element.windowTitle]).toEqual([12, true, false, 'light', '~/app — claude']);
        expect(element.getAttribute('show-thinking')).toBe('');
        expect(element.getAttribute('chrome')).toBe('false');
        expect(element.player?.events.length).toBeGreaterThan(0);
    });

    it('calls the element events’ handlers, named as the events are', async () => {
        const seen: string[] = [];
        const { container } = render(
            <conversation-player log={SAMPLE} autoplay={false} onended={() => seen.push('ended')} onpause={() => seen.push('pause')} />,
        );
        await settle();
        const element = container.querySelector('conversation-player')!;
        element.dispatchEvent(new Event('ended'));
        element.dispatchEvent(new Event('pause'));
        expect(seen).toEqual(['ended', 'pause']);
    });

    it('goes back to the defaults when props are dropped', async () => {
        const { container, rerender } = render(<conversation-player log={SAMPLE} rows={12} loop autoplay={false} window-title="T" />);
        await settle();
        rerender(<conversation-player log={SAMPLE} />);
        await settle();
        const element = container.querySelector('conversation-player')!;
        expect([element.rows, element.loop, element.autoplay, element.windowTitle]).toEqual([18, false, true, '']);
        for (const name of ['rows', 'loop', 'autoplay', 'window-title']) expect(element.hasAttribute(name), name).toBe(false);
    });

    it('is typed: an attribute on by default takes "false", not false', () => {
        // @ts-expect-error React removes an attribute given false, and a missing chrome is on.
        const wrong = <conversation-player chrome={false} />;
        // @ts-expect-error The element has no such attribute.
        const unknown = <conversation-player colour="red" />;
        expect([wrong, unknown]).toHaveLength(2);
    });
});
