import { eastAsianWidth } from 'get-east-asian-width';

/*
  Text as a terminal grid sees it: grapheme clusters (a letter with its marks, an emoji with its modifiers and
  joiners are one unit), each taking 0, 1 or 2 cells.
*/

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const EMOJI_PRESENTATION = /\p{Emoji_Presentation}|️|\p{Extended_Pictographic}‍/u;
export const ZWJ = '‍';
export const ZWNJ = '‌';

/** The cells a grapheme cluster takes: 0 (controls, zero-width characters), 1, or 2 (wide: CJK, emoji). */
export const clusterWidth = (cluster: string): 0 | 1 | 2 => {
    const cp = cluster.codePointAt(0) ?? 0;
    if (cp < 0x20 || (cp >= 0x7f && cp < 0xa0) || cp === 0x200b || cp === 0x200c || cp === 0x200d || cp === 0x2060 || cp === 0xfeff) return 0;
    if (EMOJI_PRESENTATION.test(cluster)) return 2;
    return eastAsianWidth(cp, { ambiguousAsWide: false }) === 2 ? 2 : 1;
};

/** A string's grapheme clusters, with where each starts (in UTF-16 code units). */
export const graphemes = (text: string): { segment: string; index: number }[] => [...segmenter.segment(text)].map(({ segment, index }) => ({ segment, index }));

/** The cells a string takes. */
export const stringWidth = (text: string): number => graphemes(text).reduce((n, { segment }) => n + clusterWidth(segment), 0);
