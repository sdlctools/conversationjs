/**
 * **The site's English words**, keyed as the boilerplate's catalog (`src/locales/en.ts` there), so a translation
 * library can take this file as it is when the site gets a second language (docs/design/blog.md). For now only the
 * blog reads it, through `src/i18n.ts`.
 */
export const en = {
    app: {
        brandText: 'conversationjs',
        /** The site's description: every page's `<meta name="description">` with none of its own (`views/main/DocumentHead.tsx`). */
        description:
            'Replay Claude Code sessions in the browser as a live terminal: a finished session or one still being written, with its stats, as a GIF, or embedded in your own page.',
        /** The words of the site's share image (`src/assets/share/default.png`), for a link preview. */
        shareImageAlt: "conversationjs: a terminal window replaying a Claude Code session, beside the library's name.",
    },
    /** Each page's name: its title's first part, and its `h1` where the page has none of its own. */
    pages: {
        player: 'Claude Code sessions, replayed',
        export: 'Export GIF',
        redact: 'Redact a session log',
        code: 'Get the code',
        blog: 'Blog',
        notFound: 'Not found',
    },
    /** A page's own description, for its `<meta name="description">` and link previews. */
    descriptions: {
        export: 'Turn a Claude Code session into an animated GIF in your browser: pick a log, the size and the speed, and download it.',
        redact: 'Mask the secrets in a Claude Code session log and take out what a reader never sees, in your browser: tick what to mask, inspect every finding, download the result.',
        code: 'The code to embed a Claude Code session in your page, for HTML, React, Vue, Angular or Svelte, and a link to a live preview that runs it.',
    },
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
