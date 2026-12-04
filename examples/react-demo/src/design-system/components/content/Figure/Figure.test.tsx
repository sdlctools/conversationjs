import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { expectNoAxeViolations } from '../../../../test/axe';
import Figure from './Figure';

describe('Figure', () => {
    it('is a figure of the image, named by its alt, its caption under it', async () => {
        render(<Figure src="/photo.png" alt="A hill" caption="The ridge at noon." testId="probe" />);
        const figure = screen.getByRole('figure');
        expect(figure).toBe(screen.getByTestId('probe'));
        const image = screen.getByRole('img', { name: 'A hill' });
        expect(image).toHaveAttribute('src', '/photo.png');
        expect(image).toHaveAttribute('loading', 'lazy');
        expect(screen.getByTestId('probe-caption').tagName).toBe('FIGCAPTION');
        expect(screen.getByTestId('probe-caption')).toHaveTextContent('The ridge at noon.');
        await expectNoAxeViolations(figure);
    });

    it('has no caption when none is given, and an empty alt is decorative', () => {
        render(<Figure src="/photo.png" alt="" testId="probe" />);
        expect(screen.queryByTestId('probe-caption')).toBeNull();
        expect(screen.queryByRole('img')).toBeNull();
        expect(screen.getByTestId('probe-image')).toHaveAttribute('alt', '');
    });

    it('links to the image full size, in the same tab, by the given name', async () => {
        render(<Figure src="/photo.png" alt="" fullSize={{ label: 'The photo, full size' }} testId="probe" />);
        const link = screen.getByRole('link', { name: 'The photo, full size' });
        expect(link).toHaveAttribute('href', '/photo.png');
        expect(link).not.toHaveAttribute('target');
        await expectNoAxeViolations(screen.getByTestId('probe'));
    });

    it('takes its width, height, place and look', () => {
        render(<Figure src="/p.png" alt="P" width="60%" maxHeight="50vh" align="start" fit="cover" rounded border shadow testId="probe" />);
        const figure = screen.getByTestId('probe');
        expect(figure).toHaveStyle({ width: '60%' });
        expect(screen.getByTestId('probe-image')).toHaveStyle({ height: '100%', display: 'block' });
    });

    it('needs an alt', () => {
        // @ts-expect-error alt is required ("" for a decorative image)
        render(<Figure src="/p.png" testId="t" />);
    });
});
