/**
 * **A document's sections** — the tree `DocumentSections` shows.
 * Pure logic, split from the drawer so it can be tested without the DOM:
 * a flat list of `h2`/`h3` headings (in document order) becomes a
 * two-level tree, and each heading gets a stable, unique anchor id.
 */

export type DocumentHeadingInput = {
    level: 2 | 3;
    text: string;
    /** An id the heading already carries, kept when usable. */
    id?: string;
};

export type DocumentSection = {
    id: string;
    text: string;
    level: 2 | 3;
    children: DocumentSection[];
};

/** `Part 3 — Painted views` → `part-3-painted-views`. Non-letters become `-`; a heading with no letters falls back to `section`. */
export const slugifyHeading = (text: string): string => {
    const slug = text
        .normalize('NFKD')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, '-')
        .replace(/^-+|-+$/g, '');
    return slug === '' ? 'section' : slug;
};

/** The headings with an id each — an existing id is kept, a slug is made unique with `-2`, `-3`, … */
export const assignHeadingIds = (headings: readonly DocumentHeadingInput[]): DocumentHeadingInput[] => {
    const used = new Set<string>();
    return headings.map((heading) => {
        const base = heading.id !== undefined && heading.id.trim() !== '' ? heading.id.trim() : slugifyHeading(heading.text);
        let id = base;
        for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
        used.add(id);
        return { ...heading, id };
    });
};

/**
 * Headings → sections: each `h3` nests under the `h2` before it; an `h3`
 * before any `h2` stands alone at the top level. Call after
 * `assignHeadingIds`, so every section has an id.
 */
export const buildDocumentSections = (headings: readonly DocumentHeadingInput[]): DocumentSection[] => {
    const sections: DocumentSection[] = [];
    for (const heading of headings) {
        const section: DocumentSection = { id: heading.id ?? slugifyHeading(heading.text), text: heading.text, level: heading.level, children: [] };
        const last = sections.at(-1);
        if (heading.level === 3 && last?.level === 2) {
            last.children.push(section);
        } else {
            sections.push(section);
        }
    }
    return sections;
};

/** Every section id that has children — what the drawer opens by default. */
export const expandableSectionIds = (sections: readonly DocumentSection[]): string[] =>
    sections.filter((section) => section.children.length > 0).map((section) => section.id);

/** The parent section's id for a heading id, or `undefined` at the top level. */
export const parentSectionIdOf = (sections: readonly DocumentSection[], id: string): string | undefined =>
    sections.find((section) => section.children.some((child) => child.id === id))?.id;
