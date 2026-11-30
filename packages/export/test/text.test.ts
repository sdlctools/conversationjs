import { describe, expect, it } from 'vitest';
import { clusterWidth, graphemes } from '../src/text/clusters';
import { resolveLevels, reorder } from '../src/text/bidi';
import { joinArabicCells, joiningType, mergeArabicWords, type Cluster } from '../src/text/arabic';

const visual = (text: string, dir: 'ltr' | 'rtl' | 'auto' = 'ltr') => {
    const { levels } = resolveLevels(text, dir);
    const cells = graphemes(text).map(({ segment, index }) => ({ g: segment, level: levels ? levels[index]! : 0 }));
    return reorder(cells)
        .map((c) => c.g)
        .join('');
};
const cps = (cl: readonly Cluster[]) => cl.map((c) => [...c.g].map((ch) => ch.codePointAt(0)!.toString(16).toUpperCase()).join('+')).join(' ');
const clusters = (s: string): Cluster[] => graphemes(s).map(({ segment }) => ({ g: segment, w: clusterWidth(segment), level: 1 }));

describe('clusters and widths', () => {
    it('gives CJK and emoji two cells, controls none', () => {
        expect(clusterWidth('a')).toBe(1);
        expect(clusterWidth('漢')).toBe(2);
        expect(clusterWidth('✅')).toBe(2);
        expect(clusterWidth('ℹ️')).toBe(2);
        expect(clusterWidth('‌')).toBe(0);
        expect(clusterWidth('\u001b')).toBe(0);
    });
    it('keeps a letter with its marks, and an emoji sequence, as one cluster', () => {
        expect(graphemes('é').length).toBe(1);
        expect(graphemes('👨‍👩‍👧').length).toBe(1);
        expect(graphemes('👍🏽').length).toBe(1);
        expect(graphemes('بِسْمِ').length).toBe(3);
    });
});

describe('bidi', () => {
    it('reverses a Hebrew run inside an English line', () => {
        expect(visual('Hebrew: שלום עולם')).toBe('Hebrew: םלוע םולש');
    });
    it('keeps numbers left to right and mirrors brackets in a right-to-left run', () => {
        expect(visual('the file קובץ (גרסה 2).txt')).toBe('the file (2 הסרג) ץבוק.txt');
    });
    it("takes 'auto' from the first strong character", () => {
        expect(resolveLevels('שלום world', 'auto').rtl).toBe(true);
        expect(resolveLevels('hello שלום', 'auto').rtl).toBe(false);
        expect(resolveLevels('123 !', 'auto').rtl).toBe(false);
    });
    it("under 'rtl', end punctuation of an English line takes the paragraph's direction (as a browser)", () => {
        expect(visual('Hello world.', 'rtl')).toBe('.Hello world');
    });
});

describe('Arabic', () => {
    it('knows joining types from Unicode', () => {
        expect(joiningType('ب')).toBe('D');
        expect(joiningType('د')).toBe('R');
        expect(joiningType('ء')).toBe('U');
        expect(joiningType('ـ')).toBe('C');
        expect(joiningType('َ')).toBe('T');
        expect(joiningType('‌')).toBe('U');
    });
    it('a Persian ZWNJ stops the join (final ی before it, initial خ after it), though it rides in the cluster before', () => {
        expect(graphemes('ی\u200Cخ').map((g) => g.segment)).toEqual(['ی\u200C', 'خ']);
        expect(cps(joinArabicCells(clusters('می‌خواهم')))).toBe('FEE3 FBFD FEA7 FEEE FE8D FEEB FEE2');
        expect(cps(joinArabicCells(clusters('میخواهم')))).toBe('FEE3 FBFF FEA8 FEEE FE8D FEEB FEE2');
    });
    it('makes lam + alef the ligature, over both cells', () => {
        const out = joinArabicCells(clusters('لا'));
        expect(cps(out)).toBe('FEFB');
        expect(out[0]!.w).toBe(2);
    });
    it('merges words with their Arabic punctuation, never digits', () => {
        const out = mergeArabicWords(clusters('نعم، ٤٥٦ كتاب'));
        expect(out.filter((c) => c.word).map((c) => c.g)).toEqual(['نعم،', 'كتاب']);
        expect(out.map((c) => c.g)).toEqual(['نعم،', ' ', '٤', '٥', '٦', ' ', 'كتاب']);
    });
});
