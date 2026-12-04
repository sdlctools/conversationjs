import { useMemo, type ComponentType } from 'react';
import { Link as RouterLink } from 'react-router';
import { useTranslation } from '../../i18n';
import type { MDXComponents } from 'mdx/types';

import { markdownComponents } from '../../design-system/patterns/content';
import { Conversation } from './Conversation';
import { ArticleImage, EmbedRow, NavCards, RecentArticles } from './embeds';

/**
 * **What an article renders with** — the one map every Blog document is
 * drawn through:
 *
 * - **Markdown** is the design system's own (`markdownComponents` from
 *   `patterns/content`, the map `MarkdownText` uses): headings as written
 *   (`headingOffset: 0` — the document starts at `##`, the screen's title is
 *   the `h1`), body text, lists, quotes, links (an address starting with `/`
 *   through react-router's `Link`), fenced code a `CodeBlock`, inline code an
 *   `InlineCode`, a table a `ProseTable`, and a ` ```mermaid ` fence a
 *   `MermaidDiagram`.
 * - **Embeds**, used by name with no `import`: `MDX_EMBEDS` below — the one
 *   list of them, each with what it is for and an example, for the author
 *   guide and for any tool that offers them (an editor's palette).
 *
 * A tag not in this map fails the page at render. **Adding an embed**: the
 * component (generic ones in `embeds.tsx`; a domain one in a block), an entry
 * in `MDX_EMBEDS`, a row in the guide's components table
 * (`articles/writing-an-article/guide.mdx`) and a case in `Blog.test.tsx`.
 */

/** One component an article may embed. */
export type MdxEmbed = {
    /** The tag an article writes — `<ArticleImage …/>`. */
    name: string;
    component: ComponentType<never>;
    /** What it is for, in a line (English: the authors' and the tools' words, not the reader's). */
    description: string;
    /** Its markup at its simplest, as an article writes it. */
    example: string;
};

export const MDX_EMBEDS: readonly MdxEmbed[] = [
    {
        name: 'ArticleImage',
        component: ArticleImage,
        description: "An image beside the article, with its alt text and an optional caption (the design system's Figure).",
        example: 'import photo from "./photo.png";\n\n<ArticleImage src={photo} alt="What it shows" caption="A line under it" />',
    },
    {
        name: 'EmbedRow',
        component: EmbedRow,
        description: 'Embeds side by side, a column each (or `columns`); one column on a narrow screen.',
        example: '<EmbedRow>\n  <ArticleImage src={a} alt="…" />\n  <ArticleImage src={b} alt="…" />\n</EmbedRow>',
    },
    {
        name: 'NavCards',
        component: NavCards,
        description: 'Every article of a folder (`folder`, the whole Blog without it) as cards linking to each.',
        example: '<NavCards folder="getting-started" />',
    },
    {
        name: 'RecentArticles',
        component: RecentArticles,
        description: 'The most recent dated articles as cards, newest first (`count`, default 3).',
        example: '<RecentArticles count={3} />',
    },
    {
        name: 'Conversation',
        component: Conversation,
        description:
            "A Claude Code session playing in the article (conversationjs's TranscriptPlayer), from a masked log: `src`, and `title`, `rows`, `speed`, `loop`.",
        example: '<Conversation src="/sample-session.jsonl" title="~/stepline — claude" />',
    },
];

/** The words the map draws with — the screen's, in the page's language. */
export type MdxComponentLabels = {
    /** A code block's name while it scrolls sideways. */
    code: string;
    /** A table's name while it scrolls sideways. */
    table: string;
    /** A task list's box, said to a screen reader. */
    task: { done: string; open: string };
    /** A drawn diagram's name (without an `accTitle`), its source's summary, and its failure. */
    diagram: { diagram: string; source: string; error: string };
};

/** **The map**, from its words: Markdown through the design system, then every embed by name. Pure; `useMdxComponents` gives the page's. */
export const mdxComponents = (labels: MdxComponentLabels): MDXComponents => ({
    ...markdownComponents({
        headingOffset: 0,
        internalLink: RouterLink,
        codeLabel: labels.code,
        tableLabel: labels.table,
        taskLabels: labels.task,
        diagramLabels: labels.diagram,
        testId: 'article',
    }),
    ...Object.fromEntries(MDX_EMBEDS.map((embed) => [embed.name, embed.component])),
});

/** The map in the page's language, rebuilt only when the language changes. */
export const useMdxComponents = (): MDXComponents => {
    // `t` is new with each language, so it alone says when the words change.
    const { t } = useTranslation();
    return useMemo(
        () =>
            mdxComponents({
                code: t('blog.mdx.code'),
                table: t('blog.mdx.table'),
                task: { done: t('blog.mdx.taskDone'), open: t('blog.mdx.taskOpen') },
                diagram: { diagram: t('blog.mdx.diagram'), source: t('blog.mdx.diagramSource'), error: t('blog.mdx.diagramError') },
            }),
        [t],
    );
};
