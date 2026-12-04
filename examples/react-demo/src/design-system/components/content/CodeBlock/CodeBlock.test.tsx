import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { expectNoAxeViolations } from '../../../../test/axe';
import CodeBlock from './CodeBlock';

/** jsdom lays nothing out: make every box this much wider inside than out. */
const stubOverflow = (inner: number, outer: number) => {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(inner);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(outer);
};

describe('CodeBlock', () => {
    it('draws the code left to right, in a pre, with no keyboard stop while it fits', async () => {
        render(
            <CodeBlock label="Code" testId="probe">
                {'yarn test:run'}
            </CodeBlock>,
        );
        const pre = screen.getByTestId('probe-code');
        expect(pre.tagName).toBe('PRE');
        expect(pre).toHaveAttribute('dir', 'ltr');
        expect(pre.querySelector('code')).toHaveTextContent('yarn test:run');
        expect(pre).not.toHaveAttribute('tabindex');
        expect(screen.queryByRole('region')).toBeNull();
        await expectNoAxeViolations(screen.getByTestId('probe'));
    });

    it('while its lines scroll sideways, is a named region the keyboard reaches', async () => {
        stubOverflow(900, 300);
        const user = userEvent.setup();
        render(
            <CodeBlock label="Example: bash" testId="probe">
                {'a very long line '.repeat(40)}
            </CodeBlock>,
        );
        const region = screen.getByRole('region', { name: 'Example: bash' });
        expect(region).toBe(screen.getByTestId('probe-code'));
        await user.tab();
        expect(region).toHaveFocus();
        await expectNoAxeViolations(screen.getByTestId('probe'));
    });

    it('wrapped, never scrolls and is no stop', () => {
        stubOverflow(900, 300);
        render(
            <CodeBlock wrap testId="probe">
                {'long '.repeat(80)}
            </CodeBlock>,
        );
        expect(screen.queryByRole('region')).toBeNull();
        expect(screen.getByTestId('probe-code')).toHaveStyle({ whiteSpace: 'pre-wrap' });
    });

    it('shows its language above and its caption under, as a figure', async () => {
        render(
            <CodeBlock label="Code" language="bash" caption="Run it from the repository's root." testId="probe">
                {'yarn dev'}
            </CodeBlock>,
        );
        expect(screen.getByTestId('probe-language')).toHaveTextContent('bash');
        expect(screen.getByRole('figure')).toBe(screen.getByTestId('probe'));
        expect(screen.getByTestId('probe-caption').tagName).toBe('FIGCAPTION');
        await expectNoAxeViolations(screen.getByTestId('probe'));
    });

    it("takes a code element as it is (Markdown's pre > code)", () => {
        render(
            <CodeBlock label="Code" testId="probe">
                <code className="language-ts">{'const a = 1;'}</code>
            </CodeBlock>,
        );
        expect(screen.getByTestId('probe-code').querySelectorAll('code')).toHaveLength(1);
        expect(screen.getByTestId('probe-code').querySelector('code')).toHaveClass('language-ts');
    });

    it('needs a name unless it wraps', () => {
        // @ts-expect-error a scrolling block needs its label
        render(<CodeBlock testId="t">x</CodeBlock>);
    });
});
