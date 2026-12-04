import { Link as RouterLink, useLocation, useSearchParams } from 'react-router';
import { useTranslation } from '../../i18n';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import ArticleRoundedIcon from '@mui/icons-material/ArticleRounded';
import FolderRoundedIcon from '@mui/icons-material/FolderRounded';
import GridViewRoundedIcon from '@mui/icons-material/GridViewRounded';
import ViewListRoundedIcon from '@mui/icons-material/ViewListRounded';
import { CardGrid, FolderCard, IconCard } from '../../design-system/components/cards';
import { Breadcrumbs } from '../../design-system/components/navigation';
import { LabelChip } from '../../design-system/components/tables';
import { ViewToggle } from '../../design-system/components/toolbars';
import { asAppLanguage } from '../../i18n';
import { localizedText, localizedTextOf, type LocalizedText } from '../../lib/localizedText';
import { useOwnPageHeading, usePageTitle } from '../main/pageTitle';
import ArticleBody from './ArticleBody';
import { blogArticleCount, blogFolderChain, blogFolderContents, blogPathOf, findBlogFolder } from './articles';
import { blogPageMeta } from './blogPageMeta';
import { InLanguage } from '../shared/InLanguage';
import BlogLobbyList from './BlogLobbyList';

/** How a folder shows what it holds: every folder and article as one expandable list (the default), or cards one level down. */
export type BlogView = 'list' | 'cards';
const VIEWS: readonly BlogView[] = ['list', 'cards'];
/** The last view picked, remembered in the browser; `?view=` in the address wins over it. */
export const VIEW_KEY = 'app.blog.view';

/** The remembered view — `null` where there is none or no storage to read (a page rendered ahead of time, in Node). */
const readStoredView = (): string | null => {
    try {
        return localStorage.getItem(VIEW_KEY);
    } catch {
        return null;
    }
};

/**
 * The Blog's index (`/blog`) and a folder's (`/blog/<folder>`), read off `articles.ts`: everything under it as one
 * expandable list (`BlogLobbyList`, the default), or folder cards then article cards one level down (`?view=cards`,
 * remembered in the browser).
 */
export default function BlogIndex() {
    const { t, i18n } = useTranslation();
    const language = asAppLanguage(i18n.language);
    const path = blogPathOf(useLocation().pathname);
    const [params, setParams] = useSearchParams();
    const requested = params.get('view');
    const stored = readStoredView();
    const view: BlogView = VIEWS.includes(requested as BlogView) ? (requested as BlogView) : VIEWS.includes(stored as BlogView) ? (stored as BlogView) : 'list';
    const pickView = (next: BlogView) => {
        localStorage.setItem(VIEW_KEY, next);
        // The list's sort, page and search belong to it: a new view starts without them.
        setParams(new URLSearchParams({ view: next }), { replace: true });
    };
    const folder = path === '' ? undefined : findBlogFolder(path);
    const known = path === '' || folder !== undefined;
    const title = folder === undefined ? { text: t('blog.title'), language } : localizedTextOf(folder.title, language);
    usePageTitle(blogPageMeta(path, language).title);
    useOwnPageHeading();
    const marked = (text: LocalizedText) => {
        const shown = localizedTextOf(text, language);
        return <InLanguage language={shown.language}>{shown.text}</InLanguage>;
    };
    const { folders, articles } = blogFolderContents(path);
    const crumbs =
        path === ''
            ? []
            : [
                  { id: 'root', label: t('blog.title'), link: { component: RouterLink, to: '/blog' } },
                  ...blogFolderChain(`${path}/_`)
                      .filter((above) => above.path !== path)
                      .map((above) => ({
                          id: above.path,
                          label: marked(above.title),
                          link: { component: RouterLink, to: `/blog/${above.path}` },
                      })),
              ];
    const heading = <InLanguage language={title.language}>{title.text}</InLanguage>;
    return (
        <Box data-testid="blog-index">
            {crumbs.length > 0 && <Breadcrumbs ariaLabel={t('blog.breadcrumbs')} crumbs={crumbs} current={heading} testId="blog-index-crumbs" />}
            <Stack direction="row" spacing={2} sx={{ alignItems: 'center', justifyContent: 'space-between', mt: 1, mb: 2 }}>
                <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                    <Typography variant="h4" component="h1" sx={{ fontWeight: 600 }}>
                        {known ? heading : t('blog.missingTitle')}
                    </Typography>
                    {folder?.draft && <LabelChip label={t('blog.draft')} tone="warning" testId="blog-index-draft" />}
                </Stack>
                {known && (
                    <ViewToggle<BlogView>
                        value={view}
                        onChange={pickView}
                        ariaLabel={t('blog.view.label')}
                        options={[
                            { value: 'list', label: t('blog.view.list'), icon: <ViewListRoundedIcon fontSize="small" /> },
                            { value: 'cards', label: t('blog.view.cards'), icon: <GridViewRoundedIcon fontSize="small" /> },
                        ]}
                        testId="blog-view"
                    />
                )}
            </Stack>
            {!known ? (
                <Typography color="text.secondary" data-testid="blog-index-missing">
                    {t('blog.missingFolder')}
                </Typography>
            ) : (
                <>
                    <ArticleBody path={path} language={language} folder />
                    {view === 'list' && (folders.length > 0 || articles.length > 0) && <BlogLobbyList key={path} root={path} />}
                    {view === 'cards' && folders.length > 0 && (
                        <Box component="section" aria-labelledby="blog-folders" sx={{ mb: 3 }}>
                            <Typography id="blog-folders" variant="overline" component="h2" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                                {t('blog.folders')}
                            </Typography>
                            <CardGrid size="medium" testId="blog-folders">
                                {folders.map((inside) => (
                                    <FolderCard
                                        key={inside.path}
                                        name={
                                            inside.draft ? (
                                                <>
                                                    {marked(inside.title)}{' '}
                                                    <LabelChip label={t('blog.draft')} tone="warning" testId={`blog-draft-${inside.path}`} />
                                                </>
                                            ) : (
                                                marked(inside.title)
                                            )
                                        }
                                        icon={<FolderRoundedIcon />}
                                        count={t('blog.articles', { count: blogArticleCount(inside.path) })}
                                        detail={inside.summary === undefined ? undefined : marked(inside.summary)}
                                        link={{ component: RouterLink, to: `/blog/${inside.path}` }}
                                        openLabel={t('blog.openFolder', { name: localizedText(inside.title, language) })}
                                        testId={`blog-folder-${inside.path}`}
                                    />
                                ))}
                            </CardGrid>
                        </Box>
                    )}
                    {view === 'cards' && articles.length > 0 && (
                        <Box component="section" aria-labelledby="blog-articles">
                            <Typography id="blog-articles" variant="overline" component="h2" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                                {t('blog.articlesHeading')}
                            </Typography>
                            <CardGrid size="medium" testId="blog-articles">
                                {articles.map((article) => (
                                    <IconCard
                                        key={article.path}
                                        icon={<ArticleRoundedIcon />}
                                        label={
                                            article.draft ? (
                                                <>
                                                    {marked(article.title)}{' '}
                                                    <LabelChip label={t('blog.draft')} tone="warning" testId={`blog-draft-${article.path}`} />
                                                </>
                                            ) : (
                                                marked(article.title)
                                            )
                                        }
                                        description={marked(article.summary)}
                                        link={{ component: RouterLink, to: `/blog/${article.path}` }}
                                        testId={`blog-article-${article.path}`}
                                    />
                                ))}
                            </CardGrid>
                        </Box>
                    )}
                    {folders.length === 0 && articles.length === 0 && <Typography color="text.secondary">{t('blog.noArticles')}</Typography>}
                </>
            )}
        </Box>
    );
}
