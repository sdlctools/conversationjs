import { Suspense } from 'react';
import { useTranslation } from '../../i18n';
import Box from '@mui/material/Box';
import Typography from '@mui/material/Typography';

import { ForceLTR } from '../../design-system/theme';
import type { AppLanguage } from '../../languages';
import { articleDocument, folderDocument } from './articles';
import { useMdxComponents } from './mdxComponents';

/**
 * **An article's document, rendered** — the article's MDX, its own lazy
 * chunk, through `mdxComponents`. In a language it has no document for, the
 * English one is shown left to right whatever the page's direction
 * (`ForceLTR`, the design system's one sanctioned exception) and marked
 * `lang="en"`. With `folder`, a folder's introduction: its `index.mdx`'s
 * body, or nothing.
 */
export default function ArticleBody({ path, language, folder = false }: { path: string; language: AppLanguage; folder?: boolean }) {
    const { t } = useTranslation();
    const components = useMdxComponents();
    const document = folder ? folderDocument(path, language) : articleDocument(path, language);
    if (document === undefined && folder) return null;
    if (document === undefined) {
        return (
            <Typography color="text.secondary" data-testid="article-missing">
                {t('blog.missingArticle')}
            </Typography>
        );
    }
    const body = (
        <Suspense
            fallback={
                <Typography role="status" color="text.secondary">
                    {t('blog.loading')}
                </Typography>
            }
        >
            <document.Content components={components} />
        </Suspense>
    );
    const shown =
        document.language === language ? (
            body
        ) : (
            <ForceLTR>
                <Box lang={document.language} data-testid="article-fallback">
                    {body}
                </Box>
            </ForceLTR>
        );
    return folder ? (
        <Box data-testid="blog-folder-intro" sx={{ mb: 3 }}>
            {shown}
        </Box>
    ) : (
        <Box data-testid="article-body">{shown}</Box>
    );
}
