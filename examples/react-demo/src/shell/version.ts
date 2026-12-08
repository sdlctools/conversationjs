/*
  The release the site was built with: the packages' version (all six share it, docs/DESIGN.md, "Publishing"), read
  from packages/core/package.json at build time (vite.config.ts, and the example tests' config). The site deploys from
  main, where it is the version npm has.
*/

declare const __CONVERSATIONJS_VERSION__: string | undefined;

/** The version, `0.1.5`; null where the build didn't define it. */
export const VERSION: string | null = typeof __CONVERSATIONJS_VERSION__ === 'string' ? __CONVERSATIONJS_VERSION__ : null;

/** Its release notes on GitHub. */
export const releaseUrl = (version: string): string => `https://github.com/sdlctools/conversationjs/releases/tag/v${version}`;
