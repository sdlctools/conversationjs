import { Children, isValidElement, type ReactNode } from 'react';
import { Link as RouterLink } from 'react-router';
import { useTranslation } from '../../i18n';
import Box from '@mui/material/Box';
import ArticleRoundedIcon from '@mui/icons-material/ArticleRounded';

import { CardGrid, IconCard } from '../../design-system/components/cards';
import { Figure, type FigureProps } from '../../design-system/components/content';
import { asAppLanguage } from '../../i18n';
import { localizedTextOf, type LocalizedText } from '../../lib/localizedText';
import { InLanguage } from '../shared/InLanguage';
import { BLOG_ARTICLES, type BlogArticleEntry } from './articles';

/**
 * **The Blog's own embeds** — what an article may put in its text besides
 * Markdown, by name and with no `import` (`mdxComponents.tsx` lists them,
 * each with a line on what it is for). Generic: an image, a row, and cards of
 * the Blog's own articles.
 */

/**
 * **An image in an article** — the design system's `Figure`: put the file
 * beside the article, `import photo from "./photo.png"`, then
 * `<ArticleImage src={photo} alt="…" caption="…" />`. `alt` is required (`""`
 * for a decorative image); `width`, `maxHeight`, `align`, `fit`, `rounded`,
 * `border`, `shadow` and `fullSize` are Figure's.
 */
export function ArticleImage({ testId = 'article-image', ...figure }: Omit<FigureProps, 'testId'> & { testId?: string }) {
    return <Figure testId={testId} {...figure} />;
}

/** Embeds side by side — as many columns as children (or `columns`); one column on a narrow screen. */
export function EmbedRow({ children, columns }: { children: ReactNode; columns?: number }) {
    const count = columns ?? Math.max(1, Children.toArray(children).filter(isValidElement).length);
    return (
        <Box
            data-testid="embed-row"
            sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: `repeat(${count}, minmax(0, 1fr))` },
                gap: 3,
                alignItems: 'start',
                mb: 3,
            }}
        >
            {children}
        </Box>
    );
}

/** Articles as cards, each its title (marked when it falls back to English) and summary, linking to it. */
function ArticleCards({ articles, testId }: { articles: readonly BlogArticleEntry[]; testId: string }) {
    const { i18n } = useTranslation();
    const language = asAppLanguage(i18n.language);
    const marked = (text: LocalizedText) => {
        const shown = localizedTextOf(text, language);
        return <InLanguage language={shown.language}>{shown.text}</InLanguage>;
    };
    return (
        <Box sx={{ mb: 3 }}>
            <CardGrid size="medium" testId={testId}>
                {articles.map((article) => (
                    <IconCard
                        key={article.path}
                        icon={<ArticleRoundedIcon />}
                        label={marked(article.title)}
                        description={marked(article.summary)}
                        link={{ component: RouterLink, to: `/blog/${article.path}` }}
                        testId={`${testId}-${article.path}`}
                    />
                ))}
            </CardGrid>
        </Box>
    );
}

/** Every article of a folder (`folder`, `""` the whole Blog) as cards, in the Blog's order — `<NavCards folder="getting-started" />`. */
export function NavCards({ folder = '' }: { folder?: string }) {
    const articles = BLOG_ARTICLES.filter((article) => folder === '' || article.path.startsWith(`${folder}/`));
    return <ArticleCards articles={articles} testId="blog-nav-cards" />;
}

/** The most recent dated articles as cards, newest first — `<RecentArticles count={3} />`. */
export function RecentArticles({ count = 3 }: { count?: number }) {
    const recent = BLOG_ARTICLES.filter((article) => article.date !== undefined)
        .toSorted((a, b) => (a.date! < b.date! ? 1 : a.date! > b.date! ? -1 : 0))
        .slice(0, count);
    return <ArticleCards articles={recent} testId="blog-recent-articles" />;
}
