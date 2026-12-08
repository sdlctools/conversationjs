import { useEffect } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import Stack from '@mui/material/Stack';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useColorScheme } from '@mui/material/styles';
import DarkModeRoundedIcon from '@mui/icons-material/DarkModeRounded';
import GitHubIcon from '@mui/icons-material/GitHub';
import LightModeRoundedIcon from '@mui/icons-material/LightModeRounded';
import { Link as RouterLink, NavLink, Outlet, useLocation, useNavigate } from 'react-router';
import { PageTitleContext } from '../views/main/pageTitle';
import { releaseUrl, VERSION } from './version';
import { useShellPage } from '../views/main/shellPage';

/** The top menu, under the name: each item a path. `end`: active only on the path itself, not under it. */
export const SITE_MENU: readonly { label: string; to: string; end?: boolean }[] = [
    { label: 'Player', to: '/', end: true },
    { label: 'Export GIF', to: '/export' },
    { label: 'Redact', to: '/redact' },
    { label: 'Get the code', to: '/code' },
    { label: 'Publish a skill', to: '/publish-a-skill' },
    { label: 'For agents', to: '/for-agents' },
];

/** The blog's link: not one of the menu's actions, so in the top right corner, beside the colour-scheme switch. */
export const BLOG_LINK = { label: 'Blog', to: '/blog' } as const;

/** The repository: an icon link beside the blog's. */
export const GITHUB_LINK = { label: 'conversationjs on GitHub', href: 'https://github.com/sdlctools/conversationjs' } as const;

/** A link of the header, menu item or the blog's: quiet, the current page's marked. */
const headerLinkSx = {
    color: 'text.secondary',
    fontWeight: 500,
    fontSize: 15,
    px: 1.25,
    '&.active': { color: 'text.primary', bgcolor: 'action.selected' },
} as const;

/** The views' addresses before they were paths: `/#export` is `/export` now. */
const HASH_PATHS: Readonly<Record<string, string>> = { '#export': '/export', '#code': '/code', '#react': '/code' };

/**
 * **The site's frame** (CVJ-66, CVJ-70): the page's head (`<title>`, description, previews), the name and what it is,
 * the top menu, the blog's link, the repository's and the colour-scheme switch (top right), then the page (`<Outlet />`, in the one `main`, named by the page's title and
 * headed by its `h1`: the page's own, else a hidden one; the boilerplate's `useShellPage`). Its `app` class carries `app.css`'s colours to the pages written before the MUI theme (Player,
 * Export GIF, Get the code), in the same scheme as the theme's.
 */
export const SiteLayout = () => {
    const { mode, systemMode, setMode } = useColorScheme();
    const scheme = (mode === 'system' ? systemMode : mode) === 'light' ? 'light' : 'dark';
    const location = useLocation();
    const navigate = useNavigate();
    // The page: its title and head, its one `h1` (hidden, where the page has none of its own), the focus on a move.
    const { pageStore, head, mainProps, hiddenHeading } = useShellPage();

    useEffect(() => {
        const to = location.pathname === '/' ? HASH_PATHS[location.hash] : undefined;
        if (to) navigate(to, { replace: true });
    }, [location.pathname, location.hash, navigate]);

    return (
        <PageTitleContext.Provider value={pageStore}>
            {head}
            <div className={`app app-${scheme}`}>
                <Box component="header" sx={{ mb: 3 }}>
                    <Stack direction="row" sx={{ alignItems: 'flex-start', justifyContent: 'space-between', gap: 2 }}>
                        <div>
                            <Typography component="p" sx={{ m: 0, fontSize: 26, fontWeight: 700, letterSpacing: '-0.02em', lineHeight: 1.3 }}>
                                <Box component={RouterLink} to="/" sx={{ color: 'inherit', textDecoration: 'none' }}>
                                    conversation
                                    <Box component="span" sx={{ color: 'primary.main' }}>
                                        js
                                    </Box>
                                </Box>
                                {VERSION && (
                                    <Box
                                        component="a"
                                        href={releaseUrl(VERSION)}
                                        aria-label={`v${VERSION}: its release notes`}
                                        sx={{
                                            ml: 1.25,
                                            px: 0.875,
                                            py: 0.25,
                                            fontSize: 12,
                                            fontWeight: 500,
                                            letterSpacing: 0,
                                            verticalAlign: 'middle',
                                            color: 'text.secondary',
                                            border: 1,
                                            borderColor: 'divider',
                                            borderRadius: 99,
                                            textDecoration: 'none',
                                            '&:hover': { color: 'primary.main', borderColor: 'primary.main' },
                                        }}
                                    >
                                        v{VERSION}
                                    </Box>
                                )}
                            </Typography>
                            <Typography sx={{ mt: 0.75, color: 'text.secondary' }}>
                                Claude Code session logs, replayed as a live terminal — a finished session, or one still being written.
                            </Typography>
                        </div>
                        <Stack direction="row" sx={{ alignItems: 'center', gap: 0.5, flexShrink: 0 }}>
                            <Button component={NavLink} to={BLOG_LINK.to} size="small" sx={headerLinkSx}>
                                {BLOG_LINK.label}
                            </Button>
                            <Tooltip title="GitHub">
                                <IconButton component="a" href={GITHUB_LINK.href} aria-label={GITHUB_LINK.label}>
                                    <GitHubIcon />
                                </IconButton>
                            </Tooltip>
                            <Tooltip title={scheme === 'dark' ? 'Switch to light' : 'Switch to dark'}>
                                <IconButton
                                    onClick={() => setMode(scheme === 'dark' ? 'light' : 'dark')}
                                    aria-label={scheme === 'dark' ? 'Switch to light' : 'Switch to dark'}
                                >
                                    {scheme === 'dark' ? <LightModeRoundedIcon /> : <DarkModeRoundedIcon />}
                                </IconButton>
                            </Tooltip>
                        </Stack>
                    </Stack>
                    <Box component="nav" aria-label="Site" sx={{ mt: 2 }}>
                        <Stack component="ul" direction="row" sx={{ listStyle: 'none', m: 0, p: 0, flexWrap: 'wrap', gap: 0.5 }}>
                            {SITE_MENU.map((item) => (
                                <li key={item.to}>
                                    <Button component={NavLink} to={item.to} end={item.end} size="small" sx={headerLinkSx}>
                                        {item.label}
                                    </Button>
                                </li>
                            ))}
                        </Stack>
                    </Box>
                </Box>
                {/* The page, the site's one `main` landmark: each page is its content alone. */}
                <Box component="main" {...mainProps} sx={{ '&:focus': { outline: 'none' } }}>
                    {hiddenHeading}
                    <Outlet />
                </Box>
            </div>
        </PageTitleContext.Provider>
    );
};
