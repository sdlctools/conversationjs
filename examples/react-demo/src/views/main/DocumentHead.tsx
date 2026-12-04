import { useLocation } from 'react-router';
import { useTranslation } from '../../i18n';

import { asAppLanguage, supportedLanguages } from '../../i18n';
import { documentHeadTags, type HeadTag } from './documentHead';
import { PAGE_HEAD_ATTRIBUTE, SITE_SHARE_IMAGE, siteRoot } from './siteHead';
import type { PageMeta } from './routeHandle';

const keyOf = (tag: HeadTag): string =>
    tag.tag === 'link' ? `link:${tag.rel}:${tag.hrefLang ?? ''}` : `meta:${'name' in tag ? tag.name : tag.property}:${tag.content}`;

/**
 * **The document's head** — the shell's (`Layout.tsx`): the `<title>` and
 * every tag of `documentHeadTags` for the page at this address, from its
 * route's `handle` (`meta`, `description`, `routeHandle.ts`) and the app's
 * defaults — `app.description`, the site's share image and its words
 * (`app.shareImageAlt`). React 19 hoists each into `<head>`, in the browser
 * and in a page rendered ahead of time alike.
 */
export function DocumentHead({
    title,
    name,
    meta,
    descriptionKey,
}: {
    /** The document's `<title>` — "First steps — Blog — My App". */
    title: string;
    /** The page's own name — the record's, the screen's, or the site's on the front page. */
    name: string;
    meta: PageMeta | undefined;
    descriptionKey: string | undefined;
}) {
    const { t, i18n } = useTranslation();
    const language = asAppLanguage(i18n.language);
    const { pathname } = useLocation();
    const tags = documentHeadTags({
        language,
        path: meta?.path ?? pathname,
        name,
        description: meta?.description ?? t(descriptionKey ?? 'app.description'),
        siteName: t('app.brandText'),
        kind: meta?.kind ?? 'website',
        published: meta?.published,
        modified: meta?.modified,
        tags: meta?.tags,
        languages: meta?.languages ?? supportedLanguages,
        index: meta?.index ?? true,
        siteRoot: siteRoot(),
        image: meta?.image !== undefined ? { url: meta.image, alt: meta.imageAlt } : { url: SITE_SHARE_IMAGE, alt: t('app.shareImageAlt') },
    });
    const marked = { [PAGE_HEAD_ATTRIBUTE]: '' };
    return (
        <>
            <title {...marked}>{title}</title>
            {tags.map((tag) =>
                tag.tag === 'link' ? (
                    <link key={keyOf(tag)} rel={tag.rel} href={tag.href} hrefLang={tag.hrefLang} {...marked} />
                ) : 'name' in tag ? (
                    <meta key={keyOf(tag)} name={tag.name} content={tag.content} {...marked} />
                ) : (
                    <meta key={keyOf(tag)} property={tag.property} content={tag.content} {...marked} />
                ),
            )}
        </>
    );
}
