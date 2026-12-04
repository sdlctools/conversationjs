import createCache from '@emotion/cache';

/**
 * The left-to-right emotion cache `ForceLTR` renders under. The boilerplate also has a right-to-left one (with
 * `@mui/stylis-plugin-rtl`), added here with Hebrew; the distinct `key` keeps the two caches' rules apart.
 */
export const ltrCache = createCache({
    key: 'muiltr',
    stylisPlugins: [],
});
