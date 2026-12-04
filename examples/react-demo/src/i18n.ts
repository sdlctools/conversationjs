import { en } from './locales/en';
import { defaultLanguage, supportedLanguages, type AppLanguage } from './languages';

/*
  **The site's words, in react-i18next's shape** (CVJ-69, docs/design/blog.md). The blog's screens are ported from the
  boilerplate, which reads its words with react-i18next; the site ships English alone, so this module stands in with
  the same surface: `useTranslation()` → `{ t, i18n: { language } }`, `t(key, { name, count })` with `{{name}}`
  interpolation and `_one` / `_other` plurals. Adding a language replaces this module with react-i18next and a second
  catalog beside `locales/en.ts`; the screens' code stays as it is.
*/

export { defaultLanguage, rtlLanguages, supportedLanguages, type AppLanguage } from './languages';

/** A language tag (`en-GB`) as one the site ships, else the default. */
export const asAppLanguage = (language: string | undefined): AppLanguage => {
    const base = (language ?? '').split('-')[0];
    return (supportedLanguages as readonly string[]).includes(base ?? '') ? (base as AppLanguage) : defaultLanguage;
};

type Catalog = { readonly [key: string]: string | Catalog };
type Values = Readonly<Record<string, unknown>> & { count?: number };

const lookup = (catalog: Catalog, key: string): string | undefined => {
    let node: string | Catalog | undefined = catalog;
    for (const part of key.split('.')) node = typeof node === 'object' ? node[part] : undefined;
    return typeof node === 'string' ? node : undefined;
};

const plurals = new Intl.PluralRules('en');

/**
 * The words for `key` (dot-separated), with `{{name}}` filled from `values`; with a `count`, the key's plural form
 * (`key_one`, `key_other`). A key with no words is returned as it is, as react-i18next does, so a gap shows.
 */
export const t = (key: string, values: Values = {}): string => {
    const words = (values.count !== undefined && lookup(en, `${key}_${plurals.select(values.count)}`)) || lookup(en, key);
    if (words === undefined) return key;
    return words.replace(/\{\{\s*(\w+)\s*\}\}/g, (match, name: string) => (name in values ? String(values[name]) : match));
};

const i18n = { language: defaultLanguage as string };

/** The words and the language, as react-i18next's hook gives them. */
export const useTranslation = () => ({ t, i18n });

export default i18n;
