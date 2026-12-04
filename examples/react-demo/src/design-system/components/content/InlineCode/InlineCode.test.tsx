import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { expectNoAxeViolations } from '../../../../test/axe';
import InlineCode from './InlineCode';

describe('InlineCode', () => {
    it('is a code element, left to right and isolated from the words around it', async () => {
        render(
            <p dir="rtl">
                מריצים <InlineCode testId="probe">yarn test:run</InlineCode> עכשיו
            </p>,
        );
        const code = screen.getByTestId('probe');
        expect(code.tagName).toBe('CODE');
        expect(code).toHaveAttribute('dir', 'ltr');
        expect(code).toHaveTextContent('yarn test:run');
        expect(code).toHaveStyle({ unicodeBidi: 'isolate' });
        await expectNoAxeViolations(code.parentElement!);
    });

    it('needs no test id', () => {
        render(<InlineCode>x</InlineCode>);
        expect(screen.getByText('x').tagName).toBe('CODE');
    });
});
