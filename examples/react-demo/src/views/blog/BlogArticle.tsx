import { useRef, useState } from 'react';
import { Link as RouterLink, useLocation } from 'react-router';
import { useTranslation } from '../../i18n';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import FormatListBulletedRoundedIcon from '@mui/icons-material/FormatListBulletedRounded';

import { Breadcrumbs } from '../../design-system/components/navigation';
import { IconAction } from '../../design-system/components/toolbars';
import { DocumentSections } from '../../design-system/patterns/content';
import { asAppLanguage } from '../../i18n';
import { localizedTextOf } from '../../lib/localizedText';
import { useOwnPageHeading, usePageTitle } from '../main/pageTitle';
import { useShellCompact } from '../main/shellCompact';
import { InLanguage } from '../shared/InLanguage';
import ArticleBody from './ArticleBody';
import { ArticleHeader } from './ArticleHeader';
import { blogFolderChain, blogPathOf, findBlogArticle } from './articles';
import { blogPageMeta } from './blogPageMeta';

/** The "On this page" drawer's id — its toggle's `aria-controls`. */
export const ARTICLE_SECTIONS_ID = 'blog-article-sections';

/**
 * A Blog article at `/blog/<path>`: breadcrumbs, its header (the page's `h1`,
 * a Draft chip, its dates), then its MDX document, with its sections — the
 * design system's `DocumentSections` — in a drawer at the inline end.
 */
export default function BlogArticle() {
    const { t, i18n } = useTranslation();
    const language = asAppLanguage(i18n.language);
    const path = blogPathOf(useLocation().pathname);
    const article = findBlogArticle(path);
    const title = article === undefined ? undefined : localizedTextOf(article.title, language);
    usePageTitle(blogPageMeta(path, language).title);
    useOwnPageHeading();
    const compact = useShellCompact();
    const bodyRef = useRef<HTMLDivElement>(null);
    /* The sections drawer: open by default on a wide window, shut under
     the shell's breakpoint — until the reader says otherwise. */
    const [openOverride, setOpenOverride] = useState<boolean | null>(null);
    const sectionsOpen = openOverride ?? !compact;
    const [sectionCount, setSectionCount] = useState(0);
    const crumbs = [
        { id: 'root', label: t('blog.title'), link: { component: RouterLink, to: '/blog' } },
        ...blogFolderChain(path).map((folder) => {
            const name = localizedTextOf(folder.title, language);
            return {
                id: folder.path,
                label: <InLanguage language={name.language}>{name.text}</InLanguage>,
                link: { component: RouterLink, to: `/blog/${folder.path}` },
            };
        }),
    ];
    return (
        <Box data-testid="blog-article">
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                    <Breadcrumbs
                        ariaLabel={t('blog.breadcrumbs')}
                        crumbs={crumbs}
                        current={title === undefined ? t('blog.missingTitle') : <InLanguage language={title.language}>{title.text}</InLanguage>}
                        testId="blog-article-crumbs"
                    />
                </Box>
                {article !== undefined && sectionCount > 0 && (
                    <Button
                        size="small"
                        variant={sectionsOpen ? 'contained' : 'outlined'}
                        startIcon={<FormatListBulletedRoundedIcon fontSize="small" />}
                        aria-expanded={sectionsOpen}
                        aria-controls={ARTICLE_SECTIONS_ID}
                        onClick={() => setOpenOverride(!sectionsOpen)}
                        data-testid="blog-sections-toggle"
                        sx={{ flexShrink: 0 }}
                    >
                        {t('blog.sections')}
                    </Button>
                )}
            </Box>
            <Box sx={{ mt: 1, mb: 2 }}>
                {article === undefined || title === undefined ? (
                    <Typography variant="h4" component="h1" sx={{ fontWeight: 600 }}>
                        {t('blog.missingTitle')}
                    </Typography>
                ) : (
                    <ArticleHeader title={title.text} titleLanguage={title.language} draft={article.draft} date={article.date} updated={article.updated} />
                )}
            </Box>
            {article === undefined ? (
                <Typography color="text.secondary" data-testid="blog-article-missing">
                    {t('blog.missingArticle')}
                </Typography>
            ) : (
                <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 2 }}>
                    <Box ref={bodyRef} sx={{ flexGrow: 1, minWidth: 0 }}>
                        <ArticleBody path={article.path} language={language} />
                    </Box>
                    <DocumentSections
                        containerRef={bodyRef}
                        documentKey={`${article.path}:${language}`}
                        open={sectionsOpen}
                        onOpenChange={setOpenOverride}
                        onCountChange={setSectionCount}
                        compact={compact}
                        labels={{
                            title: t('blog.onThisPage'),
                            sections: t('blog.sections'),
                            close: t('blog.closeSections'),
                            expand: (name) => t('blog.expandSection', { name }),
                            collapse: (name) => t('blog.collapseSection', { name }),
                        }}
                        testId={ARTICLE_SECTIONS_ID}
                    />
                </Box>
            )}
        </Box>
    );
}
