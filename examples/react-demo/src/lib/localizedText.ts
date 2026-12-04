// With its extension, as `articleFrontmatter.ts` imports the language list: both stay runnable in Node (`tsconfig.node.json`).
import type { AppLanguage } from '../languages.ts';

/** A text in each language it is written in — English always, as every language falls back to it. */
export type LocalizedText = { en: string } & Partial<Record<AppLanguage, string>>;

/** The text in `language`, or English where it has none. */
export const localizedText = (text: LocalizedText, language: AppLanguage): string => text[language] ?? text.en;

/** The text in `language` and which language it actually is — so a fallback can be marked `lang="en"`. */
export const localizedTextOf = (text: LocalizedText, language: AppLanguage): { text: string; language: AppLanguage } =>
    text[language] !== undefined ? { text: text[language], language } : { text: text.en, language: 'en' };
