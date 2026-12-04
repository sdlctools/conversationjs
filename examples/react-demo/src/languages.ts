/**
 * **The languages the site ships**: the list alone, with nothing of an i18n library, so code that runs outside the
 * browser (the blog's build plugin, `plugins/blogArticles.ts`) can read it. English only for now; the articles' file
 * format is ready for more (`<path>.he.mdx` beside `<path>.mdx`, docs/design/blog.md): a language added here is
 * accepted by the build at once.
 */
export const supportedLanguages = ['en'] as const;

export type AppLanguage = (typeof supportedLanguages)[number];

/** Languages whose layout mirrors. None yet. */
export const rtlLanguages: readonly AppLanguage[] = [];

export const defaultLanguage: AppLanguage = 'en';
