import { useMemo, type ReactNode } from 'react';
import createCache from '@emotion/cache';
import { CacheProvider } from '@emotion/react';
import CssBaseline from '@mui/material/CssBaseline';
import { ThemeProvider } from '@mui/material/styles';
import { buildTheme, usePrefersReducedMotion } from '../design-system/theme';
import { conversationjsTheme } from '../design-system/themes/conversationjs';

/**
 * The site's emotion cache: one the static build can read what a page used from (`src/entry-server.tsx`), and the
 * browser's picks up the styles a pre-rendered page brought (`<style data-emotion="css …">`) when it is made.
 */
export const siteCache = createCache({ key: 'css' });

/**
 * **The site's look**: the conversationjs theme with both colour schemes as CSS variables, switched by the
 * `data-mui-color-scheme` attribute (the header's switch, kept by MUI in `localStorage`). Dark unless the reader
 * chose light, as the site has always opened. The reader's reduced-motion setting reaches the theme here: no
 * transitions and no ripple.
 */
export const SiteTheme = ({ children }: { children: ReactNode }) => {
    const reducedMotion = usePrefersReducedMotion();
    const theme = useMemo(() => buildTheme(conversationjsTheme, 'both', 'ltr', { reducedMotion, defaultColorScheme: 'dark' }), [reducedMotion]);
    return (
        <CacheProvider value={siteCache}>
            <ThemeProvider theme={theme} defaultMode="dark" disableTransitionOnChange>
                {/* The browser's own chrome (scrollbars, form controls) follows the scheme. */}
                <CssBaseline enableColorScheme />
                {children}
            </ThemeProvider>
        </CacheProvider>
    );
};
