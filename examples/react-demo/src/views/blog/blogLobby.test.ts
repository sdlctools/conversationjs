import { describe, expect, it } from 'vitest';

import type { BlogArticleEntry, BlogFolder } from './articles';
import { articleMatches, lobbyFolderPaths, lobbyRows, type LobbyOptions } from './blogLobby';

const folder = (path: string, title: string): BlogFolder => ({ path, title: { en: title }, draft: false });
const article = (path: string, title: string, more: Partial<BlogArticleEntry> = {}): BlogArticleEntry => ({
    path,
    title: { en: title },
    summary: { en: `About ${title}` },
    draft: false,
    languages: ['en'],
    ...more,
});
const folders = [folder('guides', 'Guides'), folder('guides/deep', 'Deep'), folder('notes', 'Notes')];
const articles = [
    article('guides/intro', 'Intro', { date: '2026-01-10' }),
    article('guides/deep/maths', 'Maths', { date: '2026-03-01', updated: '2026-04-01' }),
    article('notes/old', 'Old note', { date: '2025-06-01', tags: ['archive'] }),
    article('welcome', 'Welcome', { date: '2026-02-01', summary: { en: 'Start here' } }),
    article('about', 'About'),
];
const rows = (more: Partial<LobbyOptions> = {}) =>
    lobbyRows({
        root: '',
        sort: 'date',
        direction: 'desc',
        closed: new Set(),
        query: '',
        language: 'en',
        folders,
        articles,
        ...more,
    }).map((row) => `${'  '.repeat(row.depth)}${row.kind === 'folder' ? `[${row.folder.path}]` : row.article.path}`);

describe("the blog's lobby rows", () => {
    it('walks every folder open, folders before articles, newest first; a folder by its newest article', () => {
        expect(rows()).toEqual(['[guides]', '  [guides/deep]', '    guides/deep/maths', '  guides/intro', '[notes]', '  notes/old', 'welcome', 'about']);
    });

    it('gives a folder its count and its newest dates, counting every level under it', () => {
        const guides = lobbyRows({ root: '', sort: 'date', direction: 'desc', closed: new Set(), query: '', language: 'en', folders, articles })[0];
        expect(guides).toMatchObject({ kind: 'folder', count: 2, date: '2026-03-01', updated: '2026-04-01', open: true });
    });

    it('sorts by title, and the other way', () => {
        expect(rows({ sort: 'title', direction: 'asc' })).toEqual([
            '[guides]',
            '  [guides/deep]',
            '    guides/deep/maths',
            '  guides/intro',
            '[notes]',
            '  notes/old',
            'about',
            'welcome',
        ]);
        expect(rows({ sort: 'date', direction: 'asc' })).toEqual([
            '[notes]',
            '  notes/old',
            '[guides]',
            '  [guides/deep]',
            '    guides/deep/maths',
            '  guides/intro',
            'welcome',
            'about',
        ]);
    });

    it("hides a closed folder's contents, the folder still shown closed", () => {
        expect(rows({ closed: new Set(['guides']) })).toEqual(['[guides]', '[notes]', '  notes/old', 'welcome', 'about']);
        expect(rows({ closed: new Set(lobbyFolderPaths('', folders)) })).toEqual(['[guides]', '[notes]', 'welcome', 'about']);
    });

    it('starts under a folder', () => {
        expect(rows({ root: 'guides' })).toEqual(['[guides/deep]', '  guides/deep/maths', 'guides/intro']);
        expect(lobbyFolderPaths('guides', folders)).toEqual(['guides/deep']);
    });

    it('searches titles, summaries, tags and paths, opening the folders it shows', () => {
        expect(rows({ query: 'maths', closed: new Set(['guides', 'guides/deep']) })).toEqual(['[guides]', '  [guides/deep]', '    guides/deep/maths']);
        expect(rows({ query: 'start HERE' })).toEqual(['welcome']);
        expect(rows({ query: 'ARCHIVE' })).toEqual(['[notes]', '  notes/old']);
        expect(rows({ query: 'nothing like it' })).toEqual([]);
        // a folder's own title keeps everything in it
        expect(rows({ query: 'deep' })).toEqual(['[guides]', '  [guides/deep]', '    guides/deep/maths']);
        expect(articleMatches(articles[0]!, '  ')).toBe(true);
    });
});
