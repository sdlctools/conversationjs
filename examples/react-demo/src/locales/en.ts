/**
 * **The site's English words**, keyed as the boilerplate's catalog (`src/locales/en.ts` there), so a translation
 * library can take this file as it is when the site gets a second language (docs/design/blog.md). For now only the
 * blog reads it, through `src/i18n.ts`.
 */
export const en = {
    blog: {
        title: 'Blog',
        breadcrumbs: 'Where this is in the blog',
        folders: 'Folders',
        articlesHeading: 'Articles',
        articles_one: '{{count}} article',
        articles_other: '{{count}} articles',
        openFolder: 'Open {{name}}',
        noArticles: 'No articles here yet',
        loading: 'Loading the article…',
        missingTitle: 'Not found',
        missingArticle: 'There is no article at this address.',
        missingFolder: 'There is no blog folder at this address.',
        draft: 'Draft',
        sections: 'Sections',
        onThisPage: 'On this page',
        closeSections: 'Close sections',
        expandSection: 'Expand {{name}}',
        collapseSection: 'Collapse {{name}}',
        published: 'Published {{date}}',
        updated: 'Updated {{date}}',
        view: { label: 'View', list: 'List', cards: 'Cards' },
        lobby: {
            caption: 'Every folder and article',
            hint: 'Sort by a column from its header; open or close a folder with its arrow or its row.',
            columns: { title: 'Title', tags: 'Tags', languages: 'Languages', date: 'Published', updated: 'Updated' },
            search: 'Search the articles',
            clear: 'Clear the search',
            noMatch: 'No article matches the search',
            expandAll: 'Expand all',
            collapseAll: 'Collapse all',
            expand: 'Expand {{name}}',
            collapse: 'Collapse {{name}}',
            rowsPerPage: 'Rows per page',
        },
        /** The words an article's document is drawn with (`mdxComponents.tsx`). */
        mdx: {
            code: 'Code',
            table: 'Table',
            taskDone: 'Done:',
            taskOpen: 'To do:',
            diagram: 'Diagram',
            diagramSource: "Show the diagram's source",
            diagramError: "This diagram can't be drawn",
        },
    },
};
