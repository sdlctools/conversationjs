import { useEffect, useId, useState } from 'react';
import Box from '@mui/material/Box';
import { useColorScheme, useTheme } from '@mui/material/styles';

import { CodeBlock } from '../../../components/content';
import { InlineAlert } from '../../../components/feedback';
import { drawMermaid } from './drawMermaid';

export type MermaidDiagramLabels = {
    /** The diagram's accessible name when its source has no `accTitle`. */
    diagram: string;
    /** The summary that shows the source under a drawn diagram ("Show the source"). */
    source: string;
    /** What the reader sees when the source does not parse ("This diagram can't be drawn"). */
    error: string;
};

export type MermaidDiagramProps = {
    /** The diagram's Mermaid source, as written (a document's fenced `mermaid` block). */
    source: string;
    labels: MermaidDiagramLabels;
    /** The root's test id; `data-state` is `plain` (drawing), `rendered` or `error`. */
    testId: string;
};

type Drawn = { source: string; dark: boolean; svg?: string; error?: string };

const accTitle = (source: string) => /^\s*accTitle\s*:\s*(.+)$/m.exec(source)?.[1]?.trim();

/**
 * **A Mermaid diagram, drawn** — the source of a fenced `mermaid` block,
 * rendered to SVG by the `mermaid` package, which is loaded on first use (its
 * own chunks, never the app's entry). The source is text from outside the
 * app, so it renders in mermaid's **strict** mode with HTML labels off (no
 * clicks, no HTML; mermaid sanitizes the SVG), its theme follows the page's
 * light or dark scheme, and it never mirrors (`dir="ltr"`). It is an image
 * with a name (its `accTitle`, else `labels.diagram`), its source a click
 * away. Until it is drawn the source shows as code; a source that does not
 * parse shows the error and the source, never a broken page.
 */
function MermaidDiagram({ source, labels, testId }: MermaidDiagramProps) {
    // The app's theme has CSS variables and a chosen scheme; the gallery's preview builds one
    // scheme without them, and its palette says which.
    const theme = useTheme();
    const { mode, systemMode } = useColorScheme();
    const dark = 'vars' in theme && theme.vars ? (mode === 'system' ? systemMode : mode) === 'dark' : theme.palette.mode === 'dark';
    const fontFamily = theme.typography.fontFamily;
    const domId = `mermaid-${useId().replace(/[^A-Za-z0-9_-]/g, '')}`;
    const [drawn, setDrawn] = useState<Drawn | null>(null);

    useEffect(() => {
        let cancelled = false;
        drawMermaid({ id: domId, source, dark, fontFamily })
            .then((svg) => {
                if (!cancelled) setDrawn({ source, dark, svg });
            })
            .catch((error: unknown) => {
                if (!cancelled) setDrawn({ source, dark, error: error instanceof Error ? error.message : String(error) });
            });
        return () => {
            cancelled = true;
        };
    }, [source, dark, domId, fontFamily]);

    const code = (
        <CodeBlock wrap testId={`${testId}-code`}>
            {source}
        </CodeBlock>
    );
    const current = drawn !== null && drawn.source === source && drawn.dark === dark ? drawn : null;

    if (current?.error !== undefined) {
        return (
            <Box data-testid={testId} data-state="error" sx={{ display: 'grid', gap: 1, mb: 2, '& > :last-child': { mb: 0 } }}>
                <InlineAlert severity="warning" detail={current.error} testId={`${testId}-error`}>
                    {labels.error}
                </InlineAlert>
                {code}
            </Box>
        );
    }
    if (current?.svg === undefined) {
        return (
            <Box data-testid={testId} data-state="plain" sx={{ mb: 2, '& > :last-child': { mb: 0 } }}>
                {code}
            </Box>
        );
    }
    return (
        <Box data-testid={testId} data-state="rendered" sx={{ display: 'grid', gap: 1, mb: 2 }}>
            <Box
                role="img"
                aria-label={accTitle(source) ?? labels.diagram}
                dir="ltr"
                data-testid={`${testId}-svg`}
                sx={{ overflowX: 'auto', '& svg': { maxWidth: '100%', height: 'auto' } }}
                // mermaid's own output in strict mode: sanitized by mermaid (DOMPurify), no scripts or handlers.
                dangerouslySetInnerHTML={{ __html: current.svg }}
            />
            <Box component="details" data-testid={`${testId}-source`}>
                <Box component="summary" sx={{ cursor: 'pointer', color: 'text.secondary', typography: 'body2' }}>
                    {labels.source}
                </Box>
                <Box sx={{ mt: 1, '& > :last-child': { mb: 0 } }}>{code}</Box>
            </Box>
        </Box>
    );
}

export default MermaidDiagram;
