import { useMemo, type ReactNode } from 'react';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { buildTheme, usePrefersReducedMotion } from '../design-system/theme';
import { conversationjsTheme } from '../design-system/themes/conversationjs';

/**
 * **The site's look**: the conversationjs theme with both colour schemes as CSS variables, switched by the
 * `data-mui-color-scheme` attribute (the header's switch, kept by MUI in `localStorage`). Dark unless the reader
 * chose light, as the site has always opened. The reader's reduced-motion setting reaches the theme here: no
 * transitions and no ripple.
 */
export const SiteTheme = ({ children }: { children: ReactNode }) => {
    const reducedMotion = usePrefersReducedMotion();
    const theme = useMemo(() => buildTheme(conversationjsTheme, 'both', 'ltr', { reducedMotion }), [reducedMotion]);
    return (
        <ThemeProvider theme={theme} defaultMode="dark" disableTransitionOnChange>
            {/* The browser's own chrome (scrollbars, form controls) follows the scheme. */}
            <CssBaseline enableColorScheme />
            {children}
        </ThemeProvider>
    );
};
