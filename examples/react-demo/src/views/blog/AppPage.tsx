import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';
import { useTranslation, asAppLanguage } from '../../i18n';
import { APP_PAGES_FOLDER } from '../../lib/articleFrontmatter';
import ArticleBody from './ArticleBody';
import { appPageFiles } from './articles';
import { useOwnPageHeading, usePageTitle } from '../main/pageTitle';

/**
 * **A page of the site written in MDX** (CVJ-69): `articles/app-pages/<page>.mdx`, at its own address rather than
 * under `/blog` (Publish a skill, at `/publish-a-skill`). Its title (the file's `title`) is the page's one `h1`; its
 * document is drawn as an article's is (`ArticleBody`: the same components and embeds).
 */
export default function AppPage({ page }: { page: string }) {
    const { i18n } = useTranslation();
    const language = asAppLanguage(i18n.language);
    const file = appPageFiles().find((entry) => entry.path === `${APP_PAGES_FOLDER}/${page}` && entry.language === 'en');
    // Its own `h1`, so the site's hidden one steps aside; and its title for the document's.
    useOwnPageHeading();
    usePageTitle(file?.title);
    return (
        <Box data-testid={`app-page-${page}`} sx={{ maxWidth: 820 }}>
            <Typography variant="h1" sx={{ mb: 1 }}>
                {file?.title ?? page}
            </Typography>
            {file?.summary !== undefined && <Typography sx={{ color: 'text.secondary', mb: 3, fontSize: '1.1rem' }}>{file.summary}</Typography>}
            <ArticleBody path={`${APP_PAGES_FOLDER}/${page}`} language={language} />
        </Box>
    );
}
