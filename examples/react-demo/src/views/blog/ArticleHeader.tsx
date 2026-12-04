import { useTranslation } from '../../i18n';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import { LabelChip } from '../../design-system/components/tables';
import type { AppLanguage } from '../../languages';
import { InLanguage } from '../shared/InLanguage';
import { formatBlogDate } from './blogDates';

/** An article's title as the page's `h1`, a Draft chip when it is one, and its dates under it. */
export function ArticleHeader({
    title,
    titleLanguage,
    draft = false,
    date,
    updated,
}: {
    title: string;
    titleLanguage?: AppLanguage;
    draft?: boolean;
    date?: string;
    updated?: string;
}) {
    const { t, i18n } = useTranslation();
    const dates = [
        ...(date === undefined ? [] : [t('blog.published', { date: formatBlogDate(date, i18n.language) })]),
        ...(updated === undefined ? [] : [t('blog.updated', { date: formatBlogDate(updated, i18n.language) })]),
    ];
    return (
        <Box>
            <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}>
                <Typography variant="h4" component="h1" sx={{ fontWeight: 600 }}>
                    <InLanguage language={titleLanguage}>{title}</InLanguage>
                </Typography>
                {draft && <LabelChip label={t('blog.draft')} tone="warning" testId="article-draft" />}
            </Box>
            {dates.length > 0 && (
                <Typography variant="body2" color="text.secondary" data-testid="article-dates" sx={{ mt: 0.5 }}>
                    {dates.join(' · ')}
                </Typography>
            )}
        </Box>
    );
}
