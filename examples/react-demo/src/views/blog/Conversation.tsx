import { useMemo } from 'react';
import Box from '@mui/material/Box';
import { useColorScheme } from '@mui/material/styles';
import { fromUrl, TranscriptPlayer } from '@conversationjs/react';

/** A path on the site (`/sample-session.jsonl`) under Vite's base; any other URL as it is. */
const logUrl = (src: string): string => (src.startsWith('/') ? `${import.meta.env.BASE_URL.replace(/\/$/, '')}${src}` : src);

export type ConversationProps = {
    /** The session log: a path on the site (`/sample-session.jsonl`), a URL, or an imported asset's URL. */
    src: string;
    /** The terminal window's title (`~/project — claude`). */
    title?: string;
    /** Rows of transcript (16). */
    rows?: number;
    /** Playback speed (1). */
    speed?: number;
    /** Play again from the start when it ends (on). */
    loop?: boolean;
};

/**
 * **A Claude Code session, playing in an article** (CVJ-69): conversationjs's own `TranscriptPlayer` in the site's
 * colour scheme, with its pause button in the title bar (moving content can be stopped, WCAG 2.2.2). The log should
 * be masked first (`conversationjs-redact`): an article's log is published with the site.
 */
export function Conversation({ src, title, rows = 16, speed = 1, loop = true }: ConversationProps) {
    const { mode, systemMode } = useColorScheme();
    const theme = (mode === 'system' ? systemMode : mode) === 'light' ? 'light' : 'dark';
    const source = useMemo(() => fromUrl(logUrl(src)), [src]);
    return (
        <Box data-testid="article-conversation" sx={{ my: 3 }}>
            <TranscriptPlayer source={source} title={title} rows={rows} speed={speed} loop={loop} theme={theme} />
        </Box>
    );
}
