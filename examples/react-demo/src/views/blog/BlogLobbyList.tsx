import { useMemo, useState } from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from '../../i18n';
import ArticleRoundedIcon from '@mui/icons-material/ArticleRounded';
import FolderOpenRoundedIcon from '@mui/icons-material/FolderOpenRounded';
import FolderRoundedIcon from '@mui/icons-material/FolderRounded';
import UnfoldLessRoundedIcon from '@mui/icons-material/UnfoldLessRounded';
import UnfoldMoreRoundedIcon from '@mui/icons-material/UnfoldMoreRounded';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';

import { SearchField } from '../../design-system/components/forms';
import { LabelChip, useTableUrlState } from '../../design-system/components/tables';
import { DataTable, firstDirectionOf, type DataTableColumn } from '../../design-system/patterns/tables';
import { asAppLanguage } from '../../i18n';
import { localizedText, localizedTextOf, type LocalizedText } from '../../lib/localizedText';
import { InLanguage } from '../shared/InLanguage';
import { formatBlogDate } from './blogDates';
import { lobbyFolderPaths, lobbyRows, type LobbyColumn, type LobbyRow } from './blogLobby';

type Column = LobbyColumn | 'tags' | 'languages';

/**
 * **The Blog as one list** — every folder and article under `root` in a tree table (`blogLobby.ts` walks it): a
 * folder opens and closes with its arrow or a click on its row, all open at first, "Expand all" / "Collapse all";
 * its name and an article's title are links. Sorted by a column's header (newest first by default; folders before
 * articles at each level, a folder by its newest article), searched (`?q=`), paged; the sort and page in the
 * address (`useTableUrlState`).
 */
export default function BlogLobbyList({ root }: { root: string }) {
    const { t, i18n } = useTranslation();
    const language = asAppLanguage(i18n.language);
    const navigate = useNavigate();
    const [params] = useSearchParams();
    const query = params.get('q') ?? '';
    const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());

    const marked = (text: LocalizedText) => {
        const shown = localizedTextOf(text, language);
        return <InLanguage language={shown.language}>{shown.text}</InLanguage>;
    };
    const date = (value: string | undefined, muted: boolean) =>
        value === undefined ? (
            <Box component="span" sx={{ color: 'text.secondary' }}>
                —
            </Box>
        ) : (
            <Box component="span" sx={muted ? { color: 'text.secondary' } : undefined}>
                {formatBlogDate(value, i18n.language)}
            </Box>
        );
    const nameOf = (row: LobbyRow) => localizedText(row.kind === 'folder' ? row.folder.title : row.article.title, language);

    const columns: DataTableColumn<LobbyRow, Column>[] = [
        {
            id: 'title',
            header: t('blog.lobby.columns.title'),
            rowHeader: true,
            sortable: true,
            wrap: true,
            render: (row) =>
                row.kind === 'folder' ? (
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
                        {row.open ? <FolderOpenRoundedIcon fontSize="small" color="action" /> : <FolderRoundedIcon fontSize="small" color="action" />}
                        <Typography variant="subtitle2" component="span" dir="auto">
                            {marked(row.folder.title)}
                        </Typography>
                        {row.folder.draft && <LabelChip label={t('blog.draft')} tone="warning" testId={`blog-lobby-draft-${row.folder.path}`} />}
                        <Typography variant="caption" component="span" sx={{ color: 'text.secondary' }}>
                            {t('blog.articles', { count: row.count })}
                        </Typography>
                    </Stack>
                ) : (
                    <Stack direction="row" spacing={1} sx={{ alignItems: 'flex-start' }}>
                        <ArticleRoundedIcon fontSize="small" color="action" sx={{ mt: 0.25 }} />
                        {/* An English article under the Hebrew page reads left to right; the cell's own alignment would pin it right. */}
                        <Box dir="auto" sx={{ minWidth: 0, textAlign: 'start' }}>
                            <Typography variant="body2" component="span" sx={{ fontWeight: 500 }}>
                                {marked(row.article.title)}
                            </Typography>
                            {row.article.draft && (
                                <>
                                    {' '}
                                    <LabelChip label={t('blog.draft')} tone="warning" testId={`blog-lobby-draft-${row.article.path}`} />
                                </>
                            )}
                            {/* The summary in two lines at most: the list is for finding; the article has the rest. */}
                            <Typography
                                variant="caption"
                                component="p"
                                title={localizedText(row.article.summary, language)}
                                sx={{ color: 'text.secondary', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                            >
                                {marked(row.article.summary)}
                            </Typography>
                        </Box>
                    </Stack>
                ),
        },
        {
            id: 'tags',
            header: t('blog.lobby.columns.tags'),
            wrap: true,
            width: 200,
            render: (row) =>
                row.kind === 'article' && (row.article.tags?.length ?? 0) > 0 ? (
                    <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
                        {row.article.tags!.map((tag) => (
                            <LabelChip key={tag} label={tag} tone="secondary" />
                        ))}
                    </Stack>
                ) : null,
        },
        {
            id: 'languages',
            header: t('blog.lobby.columns.languages'),
            dir: 'ltr',
            render: (row) => (row.kind === 'article' ? row.article.languages.map((l) => l.toUpperCase()).join(' · ') : null),
        },
        {
            id: 'date',
            header: t('blog.lobby.columns.date'),
            sortable: true,
            firstDirection: 'desc',
            dir: 'ltr',
            render: (row) => (row.kind === 'folder' ? date(row.date, true) : date(row.article.date, false)),
        },
        {
            id: 'updated',
            header: t('blog.lobby.columns.updated'),
            sortable: true,
            firstDirection: 'desc',
            dir: 'ltr',
            render: (row) => (row.kind === 'folder' ? date(row.updated, true) : date(row.article.updated, false)),
        },
    ];

    // No `count`: the rows depend on the sort, and the table shows the last page for one past it.
    const table = useTableUrlState<Column>({
        columns: ['title', 'date', 'updated'],
        defaultSort: 'date',
        firstDirection: firstDirectionOf(columns),
        // The list is for seeing every article at once: a page of 100, then paging.
        defaultRowsPerPage: 100,
    });
    const sort = table.sort as LobbyColumn;
    const sorted = useMemo(
        () => lobbyRows({ root, sort, direction: table.direction, closed, query, language }),
        [root, sort, table.direction, closed, query, language],
    );

    const toggle = (path: string) =>
        setClosed((now) => {
            const next = new Set(now);
            if (next.has(path)) next.delete(path);
            else next.add(path);
            return next;
        });
    const searching = query.trim() !== '';
    const linkOf = (row: LobbyRow) => `/blog/${row.kind === 'folder' ? row.folder.path : row.article.path}`;

    return (
        <DataTable<LobbyRow, Column>
            columns={columns}
            rows={sorted}
            sorted
            rowId={(row) => row.id}
            sort={{ column: table.sort, direction: table.direction }}
            onSort={(column) => table.sortBy(column)}
            hint={t('blog.lobby.hint')}
            paging={{
                page: table.page,
                rowsPerPage: table.rowsPerPage,
                onPageChange: table.setPage,
                onRowsPerPageChange: table.setRowsPerPage,
                labelRowsPerPage: t('blog.lobby.rowsPerPage'),
            }}
            tree={{
                depth: (row) => row.depth,
                open: (row) => (row.kind === 'folder' ? row.open : undefined),
                onToggle: (row) => {
                    if (row.kind === 'folder' && !searching) toggle(row.folder.path);
                },
                toggleLabel: (row, open) => t(open ? 'blog.lobby.collapse' : 'blog.lobby.expand', { name: nameOf(row) }),
            }}
            // A folder's row opens and closes it; an article's opens it. The names are real links either way.
            onRowClick={(row) => (row.kind === 'folder' ? !searching && toggle(row.folder.path) : navigate(linkOf(row)))}
            rowLink={(row) => ({ component: RouterLink, to: linkOf(row) })}
            linkColumn="title"
            rowLinkLabel={(row) => (row.kind === 'folder' ? t('blog.openFolder', { name: nameOf(row) }) : nameOf(row))}
            filters={
                <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
                    <Box sx={{ minWidth: 260, flex: '0 1 360px' }}>
                        <SearchField
                            label={t('blog.lobby.search')}
                            value={query}
                            clearLabel={t('blog.lobby.clear')}
                            onChange={(value) => table.setParams({ q: value === '' ? null : value })}
                            testId="blog-lobby-search"
                        />
                    </Box>
                    <Button
                        size="small"
                        startIcon={<UnfoldMoreRoundedIcon />}
                        disabled={searching || closed.size === 0}
                        onClick={() => setClosed(new Set())}
                        data-testid="blog-lobby-expand-all"
                    >
                        {t('blog.lobby.expandAll')}
                    </Button>
                    <Button
                        size="small"
                        startIcon={<UnfoldLessRoundedIcon />}
                        disabled={searching}
                        onClick={() => setClosed(new Set(lobbyFolderPaths(root)))}
                        data-testid="blog-lobby-collapse-all"
                    >
                        {t('blog.lobby.collapseAll')}
                    </Button>
                </Stack>
            }
            filtered={searching}
            noMatchLabel={t('blog.lobby.noMatch')}
            emptyLabel={t('blog.noArticles')}
            caption={t('blog.lobby.caption')}
            testId="blog-lobby"
        />
    );
}
