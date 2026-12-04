import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import { ThemeProvider } from '@mui/material/styles';

import { expectNoAxeViolations } from '../../../../test/axe';
import { buildTheme } from '../../../theme';
import { conversationjsTheme } from '../../../themes';
import MermaidDiagram from './MermaidDiagram';

const mermaid = vi.hoisted(() => ({
    initialize: vi.fn(),
    parse: vi.fn(async () => ({ diagramType: 'flowchart-v2' })),
    render: vi.fn(async (id: string) => ({ svg: `<svg id="${id}" data-drawn="yes"><g><text>api</text></g></svg>` })),
}));
vi.mock('mermaid', () => ({ default: mermaid }));

const LABELS = { diagram: 'Architecture diagram', source: 'Show the source', error: "This diagram can't be drawn" };
const SOURCE = 'flowchart LR\n  api --> db';

const settled = async (state: string, testId = 'd') => {
    await waitFor(() => expect(screen.getByTestId(testId)).toHaveAttribute('data-state', state));
    return screen.getByTestId(testId);
};

describe('MermaidDiagram', () => {
    beforeEach(() => {
        mermaid.initialize.mockClear();
        mermaid.parse.mockClear();
        mermaid.render.mockClear();
    });

    it('shows the source until drawn, then the SVG as a named image, its source a click away', async () => {
        render(<MermaidDiagram source={SOURCE} labels={LABELS} testId="d" />);
        expect(screen.getByTestId('d')).toHaveAttribute('data-state', 'plain');
        expect(screen.getByText(/api --> db/).closest('pre')).toHaveAttribute('dir', 'ltr');
        const root = await settled('rendered');
        const image = within(root).getByRole('img', { name: 'Architecture diagram' });
        expect(image).toHaveAttribute('dir', 'ltr');
        expect(image.querySelector('svg')).toHaveAttribute('data-drawn', 'yes');
        expect(within(root).getByText('Show the source').tagName).toBe('SUMMARY');
        await expectNoAxeViolations(root);
    });

    it('renders strictly: no HTML labels, no error diagram in the page', async () => {
        render(<MermaidDiagram source={SOURCE} labels={LABELS} testId="d" />);
        await settled('rendered');
        expect(mermaid.initialize).toHaveBeenCalledWith(
            expect.objectContaining({ securityLevel: 'strict', htmlLabels: false, suppressErrorRendering: true, startOnLoad: false, theme: 'default' }),
        );
        expect(mermaid.parse).toHaveBeenCalledWith(SOURCE);
    });

    it('follows a dark scheme', async () => {
        render(
            <ThemeProvider theme={buildTheme(conversationjsTheme, 'dark', 'ltr')}>
                <MermaidDiagram source={SOURCE} labels={LABELS} testId="d" />
            </ThemeProvider>,
        );
        await settled('rendered');
        expect(mermaid.initialize).toHaveBeenLastCalledWith(expect.objectContaining({ theme: 'dark' }));
    });

    it('draws one diagram at a time, each initialized with its own scheme just before it renders', async () => {
        const calls: string[] = [];
        mermaid.initialize.mockImplementation((config: { theme: string }) => calls.push(`init:${config.theme}`));
        mermaid.render.mockImplementation(async (id: string) => {
            calls.push('render');
            return { svg: `<svg id="${id}"></svg>` };
        });
        render(
            <>
                <MermaidDiagram source={SOURCE} labels={LABELS} testId="light" />
                <ThemeProvider theme={buildTheme(conversationjsTheme, 'dark', 'ltr')}>
                    <MermaidDiagram source={SOURCE} labels={LABELS} testId="dark" />
                </ThemeProvider>
            </>,
        );
        await settled('rendered', 'light');
        await settled('rendered', 'dark');
        expect(calls).toEqual(['init:default', 'render', 'init:dark', 'render']);
    });

    it("takes its name from the diagram's accTitle", async () => {
        render(<MermaidDiagram source={'flowchart LR\n  accTitle: How the app runs\n  a --> b'} labels={LABELS} testId="d" />);
        const root = await settled('rendered');
        expect(within(root).getByRole('img', { name: 'How the app runs' })).toBeInTheDocument();
    });

    it("a source that doesn't parse shows the error and the source, never a broken page", async () => {
        mermaid.parse.mockRejectedValueOnce(new Error('Parse error on line 2'));
        render(<MermaidDiagram source={'flowchart LR\n  a -->'} labels={LABELS} testId="d" />);
        const root = await settled('error');
        expect(within(root).getByRole('alert')).toHaveTextContent("This diagram can't be drawn");
        expect(within(root).getByText('Parse error on line 2')).toBeInTheDocument();
        expect(within(root).getByText(/a -->/).closest('pre')).toBeInTheDocument();
        expect(within(root).queryByRole('img')).toBeNull();
        expect(mermaid.render).not.toHaveBeenCalled();
        await expectNoAxeViolations(root);
    });

    it('draws again when the source changes', async () => {
        const { rerender } = render(<MermaidDiagram source={SOURCE} labels={LABELS} testId="d" />);
        await settled('rendered');
        rerender(<MermaidDiagram source={'flowchart LR\n  x --> y'} labels={LABELS} testId="d" />);
        await waitFor(() => expect(mermaid.render).toHaveBeenLastCalledWith(expect.any(String), 'flowchart LR\n  x --> y'));
        await settled('rendered');
    });

    it('needs its labels', () => {
        // @ts-expect-error labels are required (the diagram's name)
        render(<MermaidDiagram source={SOURCE} testId="t" />);
    });
});
