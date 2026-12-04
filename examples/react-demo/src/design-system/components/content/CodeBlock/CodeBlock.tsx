import type { ReactNode } from 'react';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import { monospaceOf } from '../../../theme/typography';
import { scrollRegionFocus, scrollRegionProps, useInlineOverflow } from '../inlineOverflow';

export type CodeBlockProps = {
    /** The code, as written — its text, or a `<code>` element of it (Markdown's `pre > code`). */
    children: ReactNode;
    /** The language, shown above the code in small letters (`bash`, `tsx`). Absent, none. */
    language?: string;
    /** A line under the block, seen by everyone; with it the block is a `figure`. Absent, none. */
    caption?: ReactNode;
    /** The root's test id; the code is `<testId>-code`, the language `-language`, the caption `-caption`. */
    testId: string;
} & (
    | {
          /** Long lines scroll sideways (the default): the code keeps its shape. */
          wrap?: false;
          /** The scrolling block's accessible name, read while it scrolls and is a keyboard stop ("Code", "Example: bash"). */
          label: string;
      }
    | {
          /** Long lines wrap: nothing scrolls, so no keyboard stop and no name are needed. */
          wrap: true;
          label?: string;
      }
);

/**
 * **A block of code** — machine words, always left to right (`dir="ltr"`,
 * which the RTL plugin leaves alone), in the theme's monospace face on a
 * tinted frame. Long lines scroll sideways, and while they do the frame is a
 * named region in the tab order (`label`), so a reader without a mouse can
 * scroll it; `wrap` wraps them instead. An optional language above it and a
 * caption under it (then it is a `figure`).
 */
function CodeBlock({ children, language, caption, wrap = false, label, testId }: CodeBlockProps) {
    const [ref, overflows] = useInlineOverflow<HTMLPreElement>(!wrap, children);
    const hasCaption = caption !== undefined && caption !== null && caption !== '';
    return (
        <Box component={hasCaption ? 'figure' : 'div'} data-testid={testId} sx={{ mx: 0, mt: 0, mb: 2, minWidth: 0 }}>
            <Box sx={{ borderRadius: 1, bgcolor: 'action.hover', overflow: 'hidden' }}>
                {language !== undefined && language !== '' && (
                    <Box
                        dir="ltr"
                        data-testid={`${testId}-language`}
                        sx={{
                            px: 1.5,
                            pt: 0.75,
                            typography: 'caption',
                            fontFamily: monospaceOf,
                            color: 'text.secondary',
                            textAlign: 'start',
                        }}
                    >
                        {language}
                    </Box>
                )}
                <Box
                    component="pre"
                    ref={ref}
                    dir="ltr"
                    data-testid={`${testId}-code`}
                    {...scrollRegionProps(overflows, label)}
                    sx={(theme) => ({
                        m: 0,
                        p: 1.5,
                        fontFamily: monospaceOf(theme),
                        fontSize: '0.875rem',
                        lineHeight: 1.5,
                        color: 'text.primary',
                        textAlign: 'start',
                        overflowX: wrap ? 'visible' : 'auto',
                        whiteSpace: wrap ? 'pre-wrap' : 'pre',
                        overflowWrap: wrap ? 'anywhere' : 'normal',
                        '& code': { fontFamily: 'inherit', fontSize: 'inherit', bgcolor: 'transparent', p: 0 },
                        ...scrollRegionFocus(theme),
                    })}
                >
                    {typeof children === 'string' ? <code>{children}</code> : children}
                </Box>
            </Box>
            {hasCaption && (
                <Typography component="figcaption" variant="body2" data-testid={`${testId}-caption`} sx={{ mt: 0.75, color: 'text.secondary' }}>
                    {caption}
                </Typography>
            )}
        </Box>
    );
}

export default CodeBlock;
