import type { ReactNode } from 'react';
import Box from '@mui/material/Box';

import { monospaceOf } from '../../../theme/typography';

export type InlineCodeProps = {
    /** The machine words — a prop's name, a value, a command. */
    children: ReactNode;
    testId?: string;
};

/**
 * **Code in a line of prose** — a prop's name, a value, a command: the
 * theme's monospace face on a light tint, left to right and isolated from the
 * words around it (`unicodeBidi: isolate`), so `yarn test:run` reads the same
 * inside a Hebrew sentence. Its text is the primary colour: a paragraph's
 * secondary grey on the tint would fall short of 4.5:1.
 */
function InlineCode({ children, testId }: InlineCodeProps) {
    return (
        <Box
            component="code"
            dir="ltr"
            data-testid={testId}
            sx={{
                fontFamily: monospaceOf,
                fontSize: '0.9em',
                color: 'text.primary',
                bgcolor: 'action.hover',
                px: 0.5,
                borderRadius: 0.5,
                unicodeBidi: 'isolate',
                overflowWrap: 'anywhere',
            }}
        >
            {children}
        </Box>
    );
}

export default InlineCode;
