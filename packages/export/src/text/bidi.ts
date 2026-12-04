import bidiFactory from 'bidi-js';

/*
  The Unicode bidirectional algorithm (UAX #9, via bidi-js) for a terminal grid. Levels are resolved on a whole
  logical line, then each wrapped row is put in display order (rule L2) and brackets in right-to-left runs are
  mirrored.
*/

const bidi = bidiFactory();

/** The terminal's direction (design decision 9). */
export type Direction = 'ltr' | 'rtl' | 'auto';

const RTL_SCRIPTS = /[֐-ࣿיִ-﷿ﹰ-﻿]|[\u{10800}-\u{10fff}]|[\u{1e800}-\u{1efff}]/u;

/** Whether text holds any right-to-left character (Hebrew, Arabic, Syriac, Thaana, N'Ko…). */
export const hasRtl = (text: string): boolean => RTL_SCRIPTS.test(text);

/**
 * The embedding level of each UTF-16 code unit, and the paragraph's base direction.
 * `dir: 'auto'` takes the base from the first strong character (rules P2–P3); a text with none is left to right.
 */
export const resolveLevels = (text: string, dir: Direction): { levels: Uint8Array | null; rtl: boolean } => {
    // No right-to-left character and no right-to-left base: nothing to reorder (the common case, kept cheap).
    // Under 'rtl' even an all-English line goes through the algorithm: its end punctuation takes the paragraph's
    // direction, as in a browser ("Hello." reads ".Hello").
    if (dir !== 'rtl' && !hasRtl(text)) return { levels: null, rtl: false };
    const { levels, paragraphs } = bidi.getEmbeddingLevels(text, dir);
    return { levels, rtl: ((paragraphs[0]?.level ?? 0) & 1) === 1 };
};

/** A character as drawn in a right-to-left run (`(` → `)`, `❯` → `❮`; most characters are unchanged). */
export const mirror = (ch: string): string => bidi.getMirroredCharacter(ch) ?? ch;

/** Display order for one row (rule L2): reverse every run at each level from the highest down to the lowest odd one. */
export const reorder = <T extends { level: number; g: string }>(items: readonly T[]): T[] => {
    if (!items.some((c) => c.level > 0)) return [...items];
    const out = items.map((c) => (c.level % 2 ? { ...c, g: bidi.getMirroredCharacter(c.g) ?? c.g } : c));
    const max = Math.max(...out.map((c) => c.level));
    const odd = out.filter((c) => c.level % 2).map((c) => c.level);
    const minOdd = odd.length ? Math.min(...odd) : max + 1;
    for (let level = max; level >= minOdd; level -= 1) {
        for (let i = 0; i < out.length;) {
            if (out[i]!.level < level) {
                i += 1;
                continue;
            }
            let j = i;
            while (j < out.length && out[j]!.level >= level) j += 1;
            out.splice(i, j - i, ...out.slice(i, j).reverse());
            i = j;
        }
    }
    return out;
};
