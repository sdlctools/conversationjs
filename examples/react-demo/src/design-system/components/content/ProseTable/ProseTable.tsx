import type { ReactNode } from 'react';
import Box from '@mui/material/Box';

import { scrollRegionFocus, scrollRegionProps, useInlineOverflow } from '../inlineOverflow';

export type ProseTableProps = {
    /** The table's rows — its `thead` and `tbody` (Markdown's, or written by hand). */
    children: ReactNode;
    /** The table's own `caption`, above it. Absent, none. */
    caption?: ReactNode;
    /** The frame's test id; the table is `<testId>-table`. */
    testId: string;
} & (
    | {
          /** A table wider than the column scrolls sideways (the default). */
          wrap?: false;
          /** The scrolling frame's accessible name, read while it scrolls and is a keyboard stop ("Comparison table"). */
          label: string;
      }
    | {
          /** The cells wrap, even mid-word, so the table fits the column: no scrolling, no keyboard stop, no name. */
          wrap: true;
          label?: string;
      }
);

/**
 * **A table in prose** — an article's comparison or reference, in the
 * theme's words and lines rather than the browser's: a header row in 600 over
 * a heavier rule, a rule under every row, cells at the start and on top. A
 * column's Markdown alignment (`| ---: |`) arrives as the cell's own `style`
 * and wins. Wider than the column, it scrolls sideways inside its frame, and
 * while it does the frame is a named region in the tab order (`label`);
 * `wrap` makes its cells wrap instead.
 */
function ProseTable({ children, caption, wrap = false, label, testId }: ProseTableProps) {
    const [ref, overflows] = useInlineOverflow<HTMLDivElement>(!wrap, children);
    return (
        <Box
            ref={ref}
            data-testid={testId}
            {...scrollRegionProps(overflows, label)}
            sx={(theme) => ({ overflowX: wrap ? 'visible' : 'auto', mt: 0.5, mb: 2, maxWidth: '100%', ...scrollRegionFocus(theme) })}
        >
            <Box
                component="table"
                data-testid={`${testId}-table`}
                sx={{
                    minWidth: '100%',
                    ...(wrap && { width: '100%' }),
                    borderCollapse: 'collapse',
                    typography: 'body2',
                    color: 'text.secondary',
                    '& caption': { captionSide: 'top', textAlign: 'start', pb: 0.75, color: 'text.secondary' },
                    '& th': {
                        textAlign: 'start',
                        verticalAlign: 'bottom',
                        fontWeight: 600,
                        color: 'text.primary',
                        borderBottom: 2,
                        borderColor: 'divider',
                        px: 1,
                        py: 0.75,
                    },
                    '& td': {
                        textAlign: 'start',
                        verticalAlign: 'top',
                        borderBottom: 1,
                        borderColor: 'divider',
                        px: 1,
                        py: 0.75,
                        ...(wrap && { overflowWrap: 'anywhere' }),
                    },
                }}
            >
                {caption !== undefined && caption !== null && caption !== '' && <caption data-testid={`${testId}-caption`}>{caption}</caption>}
                {children}
            </Box>
        </Box>
    );
}

export default ProseTable;
