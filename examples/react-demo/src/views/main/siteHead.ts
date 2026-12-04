import siteShareImage from '../../assets/share/default.png?url&no-inline';
import { siteRootOf } from './documentHead';

/* The site's own parts of every page's head (`DocumentHead.tsx`, `.claude/rules/static-pages.md`). */

/**
 * **The site's root URL** — `VITE_SITE_URL` with the deployment's base, or
 * `undefined` where it is unset (then no tag that needs an absolute URL is
 * written). Baked in at build time: each site is a build of its own.
 */
export const siteRoot = (): string | undefined => siteRootOf(import.meta.env.VITE_SITE_URL, import.meta.env.BASE_URL);

/** The site's own share image (`src/assets/share/default.png`, 1200 × 630) — every page's with none nearer. */
export const SITE_SHARE_IMAGE: string = siteShareImage;

/**
 * Every tag the head gets is marked, so a page the build rendered ahead of
 * time can drop its copies before the app renders its own (`src/main.tsx`):
 * React 19 adds a hoisted tag beside an existing one rather than adopting it.
 */
export const PAGE_HEAD_ATTRIBUTE = 'data-page-head';
