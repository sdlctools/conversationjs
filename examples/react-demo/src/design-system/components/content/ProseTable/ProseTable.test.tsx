import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { expectNoAxeViolations } from '../../../../test/axe';
import ProseTable from './ProseTable';

const rows = (
    <>
        <thead>
            <tr>
                <th>Option</th>
                <th style={{ textAlign: 'end' }}>Size</th>
            </tr>
        </thead>
        <tbody>
            <tr>
                <td>Small</td>
                <td style={{ textAlign: 'end' }}>12</td>
            </tr>
        </tbody>
    </>
);

const stubOverflow = (inner: number, outer: number) => {
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(inner);
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(outer);
};

describe('ProseTable', () => {
    it('is a table of its rows, its caption its name, no keyboard stop while it fits', async () => {
        render(
            <ProseTable label="Sizes" caption="The sizes" testId="probe">
                {rows}
            </ProseTable>,
        );
        const table = screen.getByRole('table', { name: 'The sizes' });
        expect(table).toBe(screen.getByTestId('probe-table'));
        expect(screen.getByRole('columnheader', { name: 'Option' })).toBeInTheDocument();
        expect(screen.getByRole('cell', { name: '12' })).toHaveStyle({ textAlign: 'end' });
        expect(screen.queryByRole('region')).toBeNull();
        expect(screen.getByTestId('probe')).not.toHaveAttribute('tabindex');
        await expectNoAxeViolations(screen.getByTestId('probe'));
    });

    it('wider than its column, is a named region the keyboard reaches and scrolls', async () => {
        stubOverflow(1200, 400);
        const user = userEvent.setup();
        render(
            <ProseTable label="Sizes" testId="probe">
                {rows}
            </ProseTable>,
        );
        const region = screen.getByRole('region', { name: 'Sizes' });
        expect(region).toBe(screen.getByTestId('probe'));
        await user.tab();
        expect(region).toHaveFocus();
        await expectNoAxeViolations(region);
    });

    it('wrapped, its cells wrap and it is never a region', () => {
        stubOverflow(1200, 400);
        render(
            <ProseTable wrap testId="probe">
                {rows}
            </ProseTable>,
        );
        expect(screen.queryByRole('region')).toBeNull();
        expect(screen.getByTestId('probe-table')).toHaveStyle({ width: '100%' });
    });

    it('needs a name unless it wraps', () => {
        // @ts-expect-error a scrolling table needs its label
        render(<ProseTable testId="t">{rows}</ProseTable>);
    });
});
