import { describe, expect, it } from 'vitest';
import { assignHeadingIds, buildDocumentSections, expandableSectionIds, parentSectionIdOf, slugifyHeading } from './sectionTree';

describe('slugifyHeading', () => {
    it('slugifies punctuation and numbering', () => {
        expect(slugifyHeading('Part 3 — Painted views')).toBe('part-3-painted-views');
        expect(slugifyHeading('What "total" does and does not claim')).toBe('what-total-does-and-does-not-claim');
    });
    it('falls back for a heading with no letters', () => {
        expect(slugifyHeading('—')).toBe('section');
    });
});

describe('assignHeadingIds', () => {
    it('keeps an existing id and dedupes slugs', () => {
        const out = assignHeadingIds([
            { level: 2, text: 'The solve' },
            { level: 3, text: 'The solve' },
            { level: 2, text: 'Other', id: 'custom' },
            { level: 2, text: 'Custom' },
        ]);
        expect(out.map((h) => h.id)).toEqual(['the-solve', 'the-solve-2', 'custom', 'custom-2']);
    });
});

describe('buildDocumentSections', () => {
    it('nests h3s under the preceding h2 (2–3 level tree)', () => {
        const tree = buildDocumentSections(
            assignHeadingIds([
                { level: 2, text: 'Part 1' },
                { level: 3, text: 'One' },
                { level: 3, text: 'Two' },
                { level: 2, text: 'Part 2' },
                { level: 2, text: 'Part 3' },
            ]),
        );
        expect(tree.map((s) => [s.text, s.children.map((c) => c.text)])).toEqual([
            ['Part 1', ['One', 'Two']],
            ['Part 2', []],
            ['Part 3', []],
        ]);
        expect(expandableSectionIds(tree)).toEqual([tree[0]!.id]);
        expect(parentSectionIdOf(tree, tree[0]!.children[1]!.id)).toBe(tree[0]!.id);
        expect(parentSectionIdOf(tree, tree[1]!.id)).toBeUndefined();
    });

    it('keeps an h3 before any h2 at the top level', () => {
        const tree = buildDocumentSections(
            assignHeadingIds([
                { level: 3, text: 'Early' },
                { level: 2, text: 'Main' },
            ]),
        );
        expect(tree.map((s) => s.level)).toEqual([3, 2]);
    });

    it('is empty with no headings', () => {
        expect(buildDocumentSections([])).toEqual([]);
    });
});
