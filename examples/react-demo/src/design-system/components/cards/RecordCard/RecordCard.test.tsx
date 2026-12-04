import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { expectNoAxeViolations } from '../../../../test/axe';
import RecordCard from './RecordCard';

describe('RecordCard', () => {
    it('opens from its square, named for the reader, with the name, line, actions and pick under it', () => {
        const onOpen = vi.fn();
        const onToggle = vi.fn();
        render(
            <RecordCard
                preview={<div data-testid="preview" />}
                name="Landing"
                caption="24 moves"
                onOpen={onOpen}
                openLabel="Open Landing"
                actions={<button>Download</button>}
                pick={{ checked: true, onToggle, label: 'Pick Landing' }}
                testId="probe"
            />,
        );
        const open = screen.getByRole('button', { name: 'Open Landing' });
        expect(open).toContainElement(screen.getByTestId('preview'));
        fireEvent.click(open);
        expect(onOpen).toHaveBeenCalledTimes(1);
        expect(screen.getByTestId('probe-name')).toHaveTextContent('Landing');
        expect(screen.getByTestId('probe')).toHaveTextContent('24 moves');
        fireEvent.click(screen.getByRole('checkbox', { name: 'Pick Landing' }));
        expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it("takes a third line and its parts' own test ids", () => {
        render(
            <RecordCard
                preview={null}
                name="x"
                caption="24 moves"
                detail="Website Defense · B20"
                onOpen={() => {}}
                openLabel="Open x"
                pick={{ checked: false, onToggle: () => {}, label: 'Pick x' }}
                openTestId="old-open"
                pickTestId="old-pick"
                testId="probe"
            />,
        );
        expect(screen.getByTestId('old-open')).toBe(screen.getByRole('button', { name: 'Open x' }));
        expect(screen.getByTestId('old-pick')).toContainElement(screen.getByRole('checkbox', { name: 'Pick x' }));
        expect(screen.getByTestId('probe')).toHaveTextContent('Website Defense · B20');
    });

    it('is no button when it has nowhere to go — a record that will not read', () => {
        render(<RecordCard preview="Cannot be read" name="x" openLabel="Open x" testId="probe" />);
        expect(screen.queryByRole('button')).toBeNull();
        expect(screen.getByTestId('probe-open')).toHaveTextContent('Cannot be read');
    });

    it('opens by a link', () => {
        render(<RecordCard preview={null} name="x" link={{ href: '/a/1' }} openLabel="Open x" testId="probe" />);
        expect(screen.getByRole('link', { name: 'Open x' })).toHaveAttribute('href', '/a/1');
    });

    it('says nothing of a chosen state when it is not chosen from', () => {
        render(<RecordCard preview={null} name="x" onOpen={() => {}} openLabel="Open x" testId="probe" />);
        expect(screen.getByRole('button', { name: 'Open x' })).not.toHaveAttribute('aria-pressed');
        expect(screen.getByTestId('probe')).not.toHaveAttribute('data-selected');
        expect(screen.queryByTestId('probe-selected')).toBeNull();
    });

    it('chosen from a grid: a toggle button pressed when selected, with a check mark beside the name', async () => {
        const user = userEvent.setup();
        function Probe() {
            const [selected, setSelected] = useState(false);
            return <RecordCard preview={null} name="Brand" onOpen={() => setSelected(!selected)} openLabel="Use Brand" selected={selected} testId="probe" />;
        }
        render(<Probe />);
        const square = screen.getByRole('button', { name: 'Use Brand' });
        expect(square).toHaveAttribute('aria-pressed', 'false');
        expect(screen.queryByTestId('probe-selected')).toBeNull();
        await user.click(square);
        expect(square).toHaveAttribute('aria-pressed', 'true');
        expect(screen.getByTestId('probe')).toHaveAttribute('data-selected', 'true');
        expect(screen.getByTestId('probe-selected')).toHaveAttribute('aria-hidden', 'true');
        await user.keyboard(' ');
        expect(square).toHaveAttribute('aria-pressed', 'false');
        await expectNoAxeViolations(screen.getByTestId('probe'));
    });

    it('chosen, as a link or a card that does nothing: aria-current', async () => {
        const { rerender } = render(<RecordCard preview={null} name="x" link={{ href: '/a/1' }} openLabel="Open x" selected testId="probe" />);
        expect(screen.getByRole('link', { name: 'Open x' })).toHaveAttribute('aria-current', 'true');
        rerender(<RecordCard preview={null} name="x" link={{ href: '/a/1' }} openLabel="Open x" selected={false} testId="probe" />);
        expect(screen.getByRole('link', { name: 'Open x' })).not.toHaveAttribute('aria-current');
        rerender(<RecordCard preview={null} name="x" openLabel="Open x" selected testId="probe" />);
        expect(screen.getByTestId('probe')).toHaveAttribute('aria-current', 'true');
        await expectNoAxeViolations(screen.getByTestId('probe'));
    });
});
