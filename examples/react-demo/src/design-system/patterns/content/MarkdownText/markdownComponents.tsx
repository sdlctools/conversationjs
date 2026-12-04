import { isValidElement, type ComponentPropsWithoutRef, type ElementType, type ReactNode } from 'react';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
import Typography from '@mui/material/Typography';

import { visuallyHidden } from '../../../components/a11y';
import { CodeBlock, InlineCode, ProseTable } from '../../../components/content';
import { MermaidDiagram, type MermaidDiagramLabels } from '../MermaidDiagram';

/**
 * **Markdown drawn in the design system** — the one map of Markdown
 * elements to MUI that `MarkdownText` renders with, and that an MDX page can
 * be handed too (`<Content components={markdownComponents(…)} />`), so a
 * page and a record's text look the same.
 *
 * - **Headings shift down** by `headingOffset` (default 1): the page's own
 *   title is its one `h1`, so a `#` in the text is an `h2`, a `##` an `h3`.
 * - **Links**: an address starting with `/` goes through `internalLink`
 *   (the screen passes react-router's `Link`; the design system knows no
 *   route), unless it names a file (`/llms.txt`, `/guide.md`: a last part
 *   with an extension), which the site serves rather than a route renders;
 *   `http(s):`, `mailto:` and relative addresses are plain links;
 *   any other scheme (`javascript:`, `data:`) is drawn as its text, not a
 *   link. A web link opens in the same tab, unless `newTabLabel` is given:
 *   then it opens a new one and says so, in words read but not seen.
 * - **Code** is the Content kit's: a fenced block a `CodeBlock` (left to
 *   right, its language above it), inline code an `InlineCode`; a table a
 *   `ProseTable`. A block or a table wider than the column scrolls and is
 *   named by `codeLabel` / `tableLabel`; without the name it wraps instead.
 * - A fenced `mermaid` block is drawn by `MermaidDiagram` when the screen
 *   gives `diagramLabels` (its words); without them it stays code.
 */
export type MarkdownComponentsOptions = {
    /** How many levels a heading moves down: 1 makes `#` an `h2`. */
    headingOffset?: number;
    /** What an in-app address (`/plans/3`) renders through — react-router's `Link`. Absent, a plain anchor. */
    internalLink?: ElementType;
    /**
     * Web links open in a new tab, and this is what a screen reader hears
     * after each one's words ("(opens in a new tab)"). Absent, they open in
     * the same tab.
     */
    newTabLabel?: string;
    /** What a screen reader hears for a task list's box (`- [x]`), in the page's language. Absent, the box is only drawn. */
    taskLabels?: { done: string; open: string };
    /** The words of a drawn diagram (`MermaidDiagram`), in the page's language. Absent, a `mermaid` block stays code. */
    diagramLabels?: MermaidDiagramLabels;
    /** The name of a code block that scrolls sideways ("Code"). Absent, long lines wrap. */
    codeLabel?: string;
    /** The name of a table that scrolls sideways ("Table"). Absent, its cells wrap. */
    tableLabel?: string;
    /** The prefix of the parts' test ids: `<testId>-code`, `-table`, `-diagram`. Absent, `markdown`. */
    testId?: string;
};

type Level = 1 | 2 | 3 | 4 | 5 | 6;
const VARIANT: Record<Level, 'h4' | 'h5' | 'h6' | 'subtitle1' | 'subtitle2'> = {
    1: 'h4',
    2: 'h5',
    3: 'h6',
    4: 'subtitle1',
    5: 'subtitle2',
    6: 'subtitle2',
};

/** Whether an address may be a link: in-app, a fragment, a relative path, the web or mail. */
/** A site path whose last part has an extension (`/llms.txt`, `/a/b.md?x`): a file, not a route. */
export const isFilePath = (href: string): boolean => /\/[^/?#]+\.[a-z0-9]+(?:[?#]|$)/i.test(href);

export const isSafeHref = (href: string): boolean => {
    const address = href.trim();
    // `//host` is another site with the page's scheme: not a relative path.
    if (address.startsWith('//')) return false;
    // A scheme: only the web's and mail's.
    if (/^[a-z][a-z0-9+.-]*:/i.test(address)) return /^(?:https?|mailto):/i.test(address);
    return true;
};

/** A fenced block's `<code>` child: its language (`language-bash`) and its text, or `null` for anything else. */
const fencedCode = (children: ReactNode): { language?: string; text: string } | null => {
    if (!isValidElement<{ className?: string; children?: ReactNode }>(children)) return null;
    const { className, children: text } = children.props;
    if (typeof text !== 'string') return null;
    const language = /(?:^|\s)language-([\w+#.-]+)/.exec(className ?? '')?.[1];
    return { ...(language !== undefined && { language }), text: text.replace(/\n$/, '') };
};

export const markdownComponents = ({
    headingOffset = 1,
    internalLink,
    newTabLabel,
    taskLabels,
    diagramLabels,
    codeLabel,
    tableLabel,
    testId = 'markdown',
}: MarkdownComponentsOptions = {}) => {
    const heading = (written: Level) => {
        const level = Math.min(6, written + headingOffset) as Level;
        const component = `h${level}` as const;
        return function Heading({ children, id }: ComponentPropsWithoutRef<'h2'>) {
            return (
                <Typography variant={VARIANT[level]} component={component} id={id} sx={{ fontWeight: 600, mt: level <= 3 ? 3 : 2, mb: 1 }}>
                    {children}
                </Typography>
            );
        };
    };
    const scrolls = (label: string | undefined) => (label === undefined ? ({ wrap: true } as const) : ({ label } as const));
    return {
        h1: heading(1),
        h2: heading(2),
        h3: heading(3),
        h4: heading(4),
        h5: heading(5),
        h6: heading(6),
        p: ({ children }: ComponentPropsWithoutRef<'p'>) => (
            <Typography variant="body1" sx={{ mt: 0.5, mb: 1.5 }}>
                {children}
            </Typography>
        ),
        a: ({ href = '', children }: ComponentPropsWithoutRef<'a'>) => {
            if (!isSafeHref(href)) return <>{children}</>;
            if (href.startsWith('/') && !isFilePath(href) && internalLink !== undefined) {
                return (
                    <Link component={internalLink} to={href}>
                        {children}
                    </Link>
                );
            }
            if (/^https?:/i.test(href) && newTabLabel !== undefined) {
                return (
                    <Link href={href} target="_blank" rel="noopener noreferrer">
                        {children}
                        <Box component="span" sx={visuallyHidden}>
                            {` ${newTabLabel}`}
                        </Box>
                    </Link>
                );
            }
            return <Link href={href}>{children}</Link>;
        },
        pre: ({ children }: ComponentPropsWithoutRef<'pre'>) => {
            const code = fencedCode(children);
            if (code !== null && code.language === 'mermaid' && diagramLabels !== undefined) {
                return <MermaidDiagram source={code.text} labels={diagramLabels} testId={`${testId}-diagram`} />;
            }
            return (
                <CodeBlock language={code?.language} testId={`${testId}-code`} {...scrolls(codeLabel)}>
                    {code?.text ?? children}
                </CodeBlock>
            );
        },
        code: ({ children }: ComponentPropsWithoutRef<'code'>) => <InlineCode>{children}</InlineCode>,
        table: ({ children }: ComponentPropsWithoutRef<'table'>) => (
            <ProseTable testId={`${testId}-table`} {...scrolls(tableLabel)}>
                {children}
            </ProseTable>
        ),
        ul: ({ children, className }: ComponentPropsWithoutRef<'ul'>) => (
            <Box
                component="ul"
                className={className}
                sx={{ mt: 0, mb: 1.5, paddingInlineStart: 3, '&.contains-task-list': { listStyle: 'none', paddingInlineStart: 1 } }}
            >
                {children}
            </Box>
        ),
        ol: ({ children, start }: ComponentPropsWithoutRef<'ol'>) => (
            <Box component="ol" start={start} sx={{ mt: 0, mb: 1.5, paddingInlineStart: 3 }}>
                {children}
            </Box>
        ),
        li: ({ children }: ComponentPropsWithoutRef<'li'>) => (
            <Typography component="li" variant="body1" sx={{ mb: 0.5, '& > p': { m: 0 } }}>
                {children}
            </Typography>
        ),
        blockquote: ({ children }: ComponentPropsWithoutRef<'blockquote'>) => (
            <Box
                component="blockquote"
                sx={{ mx: 0, mt: 0, mb: 2, paddingInlineStart: 2, borderInlineStart: '4px solid', borderColor: 'divider', color: 'text.secondary' }}
            >
                {children}
            </Box>
        ),
        // A task list's box (remark-gfm's disabled checkbox): a glyph, and its state in words for a screen reader.
        input: ({ type, checked }: ComponentPropsWithoutRef<'input'>) => {
            if (type !== 'checkbox') return null;
            return (
                <Box component="span" data-checked={checked === true} sx={{ marginInlineEnd: 0.75 }}>
                    <Box component="span" aria-hidden="true">
                        {checked === true ? '☑' : '☐'}
                    </Box>
                    {taskLabels !== undefined && (
                        <Box component="span" sx={visuallyHidden}>
                            {checked === true ? taskLabels.done : taskLabels.open}
                        </Box>
                    )}
                </Box>
            );
        },
        hr: () => <Box component="hr" sx={{ my: 2, border: 0, borderTop: 1, borderColor: 'divider' }} />,
        // Inline, as Markdown has it (an image sits in a paragraph, where a `figure` may not); a screen wanting a
        // captioned image uses the Content kit's `Figure`.
        img: ({ src, alt = '' }: ComponentPropsWithoutRef<'img'>) =>
            typeof src === 'string' && isSafeHref(src) ? (
                <Box component="img" src={src} alt={alt} loading="lazy" sx={{ maxWidth: '100%', height: 'auto' }} />
            ) : (
                <>{alt}</>
            ),
    };
};
