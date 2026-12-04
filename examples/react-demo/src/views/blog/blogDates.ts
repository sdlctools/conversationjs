/** A `YYYY-MM-DD` date from an article's frontmatter, in the reader's language — the day as written, whatever the time zone. */
export const formatBlogDate = (date: string, language: string): string =>
    new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
