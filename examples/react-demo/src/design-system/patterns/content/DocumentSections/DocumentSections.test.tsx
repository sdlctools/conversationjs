import { useRef, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { expectNoAxeViolations } from '../../../../test/axe';
import { stubReducedMotion } from '../../../../test/reducedMotion';
import DocumentSections from './DocumentSections';

const LABELS = {
    title: 'On this page',
    sections: 'Sections',
    close: 'Close sections',
    expand: (name: string) => `Expand ${name}`,
    collapse: (name: string) => `Collapse ${name}`,
};

function Host({ compact = false, onCount }: { compact?: boolean; onCount?: (n: number) => void }) {
    const ref = useRef<HTMLDivElement>(null);
    const [open, setOpen] = useState(true);
    return (
        <div style={{ display: 'flex' }}>
            <div ref={ref}>
                <h2>Why</h2>
                <p>…</p>
                <h3>The problem</h3>
                <p>…</p>
                <h2>How</h2>
                <p>…</p>
            </div>
            <DocumentSections
                containerRef={ref}
                documentKey="guide:en"
                open={open}
                onOpenChange={setOpen}
                onCountChange={onCount}
                compact={compact}
                labels={LABELS}
                testId="sections"
            />
        </div>
    );
}

describe('DocumentSections', () => {
    it("lists the document's h2s with their h3s under them, gives each heading an id and counts them", async () => {
        const onCount = vi.fn();
        render(<Host onCount={onCount} />);
        const nav = await screen.findByRole('navigation', { name: 'Sections' });
        expect(within(nav).getByRole('button', { name: 'Why' })).toBe(screen.getByTestId('sections-section-why'));
        expect(screen.getByTestId('sections-section-the-problem')).toHaveTextContent('The problem');
        expect(screen.getByRole('heading', { level: 2, name: 'Why' })).toHaveAttribute('id', 'why');
        expect(screen.getByRole('heading', { level: 2, name: 'On this page' })).toBeInTheDocument();
        await waitFor(() => expect(onCount).toHaveBeenLastCalledWith(3));
    });

    it('moves focus to a heading when its row is picked and marks it the current one; folds a group by its chevron', async () => {
        const user = userEvent.setup();
        const scrolled = vi.fn();
        Element.prototype.scrollIntoView = scrolled;
        render(<Host />);
        await user.click(await screen.findByTestId('sections-section-how'));
        expect(screen.getByRole('heading', { level: 2, name: 'How' })).toHaveFocus();
        expect(screen.getByTestId('sections-section-how')).toHaveAttribute('aria-current', 'location');
        expect(scrolled).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' });
        const toggle = screen.getByRole('button', { name: 'Collapse Why' });
        expect(toggle).toHaveAttribute('aria-expanded', 'true');
        await user.click(toggle);
        expect(screen.getByRole('button', { name: 'Expand Why' })).toHaveAttribute('aria-expanded', 'false');
        await expectNoAxeViolations(screen.getByTestId('sections'));
    });

    it('jumps rather than glides under reduced motion', async () => {
        stubReducedMotion();
        const user = userEvent.setup();
        const scrolled = vi.fn();
        Element.prototype.scrollIntoView = scrolled;
        render(<Host />);
        await user.click(await screen.findByTestId('sections-section-how'));
        expect(scrolled).toHaveBeenCalledWith({ behavior: 'auto', block: 'start' });
    });

    it('follows the section in view as the reader scrolls', async () => {
        let report: IntersectionObserverCallback = () => {};
        vi.stubGlobal(
            'IntersectionObserver',
            class {
                constructor(callback: IntersectionObserverCallback) {
                    report = callback;
                }
                observe() {}
                disconnect() {}
            },
        );
        render(<Host />);
        await screen.findByRole('navigation', { name: 'Sections' });
        const how = screen.getByRole('heading', { level: 2, name: 'How' });
        report([{ isIntersecting: true, target: how } as unknown as IntersectionObserverEntry], {} as IntersectionObserver);
        await waitFor(() => expect(screen.getByTestId('sections-section-how')).toHaveAttribute('aria-current', 'location'));
        vi.unstubAllGlobals();
    });

    it('closes from its own button', async () => {
        const user = userEvent.setup();
        render(<Host />);
        await user.click(await screen.findByRole('button', { name: 'Close sections' }));
        await waitFor(() => expect(screen.getByTestId('sections-root')).toBeInTheDocument());
    });

    it('compact, is a drawer over the page that closes once a section is picked', async () => {
        const user = userEvent.setup();
        render(<Host compact />);
        const drawer = await screen.findByTestId('sections');
        expect(drawer).toHaveAttribute('dir', 'ltr');
        await user.click(within(drawer).getByRole('button', { name: 'How' }));
        await waitFor(() => expect(screen.queryByRole('navigation', { name: 'Sections' })).toBeNull());
    });

    it('shows nothing for a document with no sections', () => {
        function Empty() {
            const ref = useRef<HTMLDivElement>(null);
            return (
                <>
                    <div ref={ref}>
                        <p>Only words.</p>
                    </div>
                    <DocumentSections containerRef={ref} documentKey="x" open onOpenChange={() => {}} compact={false} labels={LABELS} testId="sections" />
                </>
            );
        }
        render(<Empty />);
        expect(screen.queryByTestId('sections')).toBeNull();
    });

    it('needs its labels', () => {
        const ref = { current: null };
        // @ts-expect-error labels are required (the panel's and the buttons' names)
        render(<DocumentSections containerRef={ref} documentKey="x" open onOpenChange={() => {}} compact={false} testId="t" />);
    });
});
