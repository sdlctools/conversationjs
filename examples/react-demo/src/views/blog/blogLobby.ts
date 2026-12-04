import { sortRows, type SortDirection } from '../../design-system/components/tables';
import type { AppLanguage } from '../../languages';
import { localizedText, type LocalizedText } from '../../lib/localizedText';
import { BLOG_ARTICLES, BLOG_FOLDERS, type BlogArticleEntry, type BlogFolder } from './articles';

/**
 * **The Blog as one list** — the rows of the lobby's tree table (`BlogLobbyList.tsx`): every folder and article
 * under a folder, walked depth first, each level's folders before its articles, both sorted by the chosen column.
 * A folder's dates are its newest article's, so a folder sorts by what is new inside it. A search keeps the
 * articles it finds (in their title, summary, tags or path, in any language) and the folders above them, open;
 * a folder whose own title matches keeps everything in it.
 */

export type LobbyColumn = 'title' | 'date' | 'updated';

export type LobbyFolderRow = {
    kind: 'folder';
    id: string;
    folder: BlogFolder;
    depth: number;
    /** Articles anywhere under it. */
    count: number;
    /** Its newest article's date, and its newest change (an article's `updated`, else its `date`). */
    date?: string;
    updated?: string;
    open: boolean;
};
export type LobbyArticleRow = { kind: 'article'; id: string; article: BlogArticleEntry; depth: number };
export type LobbyRow = LobbyFolderRow | LobbyArticleRow;

export type LobbyOptions = {
    /** The folder the list starts under — `""` the Blog's root. */
    root: string;
    sort: LobbyColumn;
    direction: SortDirection;
    /** The folders closed by hand. A search opens every folder it shows. */
    closed: ReadonlySet<string>;
    query: string;
    language: AppLanguage;
    /** The registry, for a test's own. */
    folders?: readonly BlogFolder[];
    articles?: readonly BlogArticleEntry[];
};

const parentOf = (path: string): string => path.split('/').slice(0, -1).join('/');
const under = (path: string, folder: string) => folder === '' || path.startsWith(`${folder}/`);
const texts = (text: LocalizedText | undefined) => (text === undefined ? [] : Object.values(text));
const newest = (values: (string | undefined)[]) =>
    values
        .filter((v): v is string => v !== undefined)
        .sort()
        .at(-1);

/** Whether an article holds the search's words: its title, summary, tags or path, in any language. */
export const articleMatches = (article: BlogArticleEntry, query: string): boolean => {
    const words = query.trim().toLocaleLowerCase();
    if (words === '') return true;
    return [...texts(article.title), ...texts(article.summary), ...(article.tags ?? []), article.path].some((text) => text.toLocaleLowerCase().includes(words));
};

/** Every folder path under `root` (not `root` itself) — what "Collapse all" closes. */
export const lobbyFolderPaths = (root: string, folders: readonly BlogFolder[] = BLOG_FOLDERS): string[] =>
    folders.filter((f) => f.path !== root && under(f.path, root)).map((f) => f.path);

export function lobbyRows({ root, sort, direction, closed, query, language, folders = BLOG_FOLDERS, articles = BLOG_ARTICLES }: LobbyOptions): LobbyRow[] {
    const searching = query.trim() !== '';
    const folderMatches = (folder: BlogFolder) => texts(folder.title).some((text) => text.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()));
    // An article is shown when it matches, or when a folder above it (under the root) does.
    const shown = articles.filter(
        (article) =>
            under(article.path, root) &&
            (!searching ||
                articleMatches(article, query) ||
                folders.some((f) => f.path !== root && under(f.path, root) && under(article.path, f.path) && folderMatches(f))),
    );
    const title = (text: LocalizedText) => localizedText(text, language).toLocaleLowerCase(language);

    const folderRow = (folder: BlogFolder, depth: number): LobbyFolderRow | undefined => {
        const inside = articles.filter((a) => under(a.path, folder.path));
        if (searching && !shown.some((a) => under(a.path, folder.path))) return undefined;
        return {
            kind: 'folder',
            id: `folder:${folder.path}`,
            folder,
            depth,
            count: inside.length,
            date: newest(inside.map((a) => a.date)),
            updated: newest(inside.map((a) => a.updated ?? a.date)),
            open: searching || !closed.has(folder.path),
        };
    };
    const valueOf = (row: LobbyRow, column: LobbyColumn) => {
        if (column === 'title') return title(row.kind === 'folder' ? row.folder.title : row.article.title);
        if (row.kind === 'folder') return column === 'date' ? row.date : row.updated;
        return column === 'date' ? row.article.date : (row.article.updated ?? row.article.date);
    };
    const byTitle = (a: LobbyRow, b: LobbyRow) => String(valueOf(a, 'title')).localeCompare(String(valueOf(b, 'title')), language);

    const walk = (path: string, depth: number): LobbyRow[] => {
        const childFolders = folders
            .filter((f) => parentOf(f.path) === path)
            .map((f) => folderRow(f, depth))
            .filter((row): row is LobbyFolderRow => row !== undefined);
        const childArticles: LobbyArticleRow[] = shown
            .filter((a) => parentOf(a.path) === path)
            .map((article) => ({ kind: 'article', id: `article:${article.path}`, article, depth }));
        return [
            ...sortRows(childFolders, sort, direction, valueOf, byTitle).flatMap((row) => [row, ...(row.open ? walk(row.folder.path, depth + 1) : [])]),
            ...sortRows(childArticles, sort, direction, valueOf, byTitle),
        ];
    };
    return walk(root, 0);
}
