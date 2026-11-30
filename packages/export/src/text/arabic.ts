import { ZWJ, ZWNJ } from './clusters';

/*
  Arabic (and Persian, Urdu, Kurdish, Pashto, Sindhi…) in a grid of cells. See docs/guides/arabic.md.

  - `mergeArabicWords`: consecutive Arabic clusters (letters, their marks, tatweel, ZWJ/ZWNJ, Arabic punctuation
    after them; never digits) become one word cluster, which a shaper draws as a whole (the default).
  - `joinArabicCells`: no shaper needed: each letter becomes the presentation form its neighbours call for, one per
    cell; lam + alef becomes the mandatory ligature over two cells. The forms are derived from Unicode itself.
*/

export const ARABIC = /\p{Script=Arabic}/u;
const TATWEEL = 'ـ';
const LAM = 'ل';
const ALEFS = new Set(['آ', 'أ', 'إ', 'ا']);

/** Whether text holds any Arabic-script character (to decide whether a shaper is needed at all). */
export const hasArabic = (text: string): boolean => ARABIC.test(text);

interface Forms {
    isol: string;
    fina?: string;
    init?: string;
    medi?: string;
}
let tables: { forms: Map<string, Forms>; lamAlef: Map<string, { isol: string; fina: string }> } | undefined;

/** Each letter's presentation forms, from the blocks U+FB50–FDFF and U+FE70–FEFF grouped by their NFKC base. */
const formTables = () => {
    if (tables) return tables;
    const forms = new Map<string, Forms>();
    const lamAlef = new Map<string, { isol: string; fina: string }>();
    const groups: { base: string; cps: string[] }[] = [];
    let cur: { base: string; cps: string[] } | undefined;
    for (const [a, b] of [
        [0xfb50, 0xfdff],
        [0xfe70, 0xfeff],
    ] as const) {
        for (let cp = a; cp <= b; cp += 1) {
            const ch = String.fromCodePoint(cp);
            const base = ch.normalize('NFKC');
            if (base === ch || !ARABIC.test(base)) {
                cur = undefined;
                continue;
            }
            if (cur && cur.base === base) cur.cps.push(ch);
            else groups.push((cur = { base, cps: [ch] }));
        }
    }
    for (const { base, cps } of groups) {
        const chars = [...base];
        if (chars.length === 2 && chars[0] === LAM && ALEFS.has(chars[1]!)) {
            if (!lamAlef.has(chars[1]!)) lamAlef.set(chars[1]!, { isol: cps[0]!, fina: cps[1]! });
            continue;
        }
        if (chars.length !== 1 || forms.has(base)) continue;
        const [isol, fina, init, medi] = cps as [string, string?, string?, string?];
        if (cps.length === 4) forms.set(base, { isol, fina, init, medi });
        else if (cps.length === 2) forms.set(base, { isol, fina });
        else if (cps.length === 1) forms.set(base, { isol });
    }
    return (tables = { forms, lamAlef });
};

/** A character's joining type: D (dual), R (right), C (join-causing), T (transparent), U (none). */
export const joiningType = (ch: string): 'D' | 'R' | 'C' | 'T' | 'U' => {
    if (ch === TATWEEL || ch === ZWJ) return 'C';
    if (ch === ZWNJ) return 'U';
    if (/\p{M}/u.test(ch)) return 'T';
    const f = formTables().forms.get(ch);
    if (!f) return 'U';
    return f.init ? 'D' : f.fina ? 'R' : 'U';
};

export interface Cluster {
    g: string;
    w: number;
    level: number;
    /** A whole Arabic word (or a letter with marks), to be drawn by a shaper. */
    word?: boolean;
}

const baseOf = (c: Cluster) => [...c.g][0] ?? '';
// Intl.Segmenter attaches a ZWNJ or ZWJ to the cluster before it (they extend graphemes), so a cluster can end
// with one: a ZWNJ stops the join to the next letter, a ZWJ forces it.
const endsWith = (c: Cluster | undefined, ch: string) => Boolean(c && c.g.length > 1 && c.g.slice(1).includes(ch));
const withoutJoiners = (s: string) => s.replace(/[\u200C\u200D]/g, '');

/** Strategy A: joined presentation forms, one per cell (a letter with marks is marked `word`, for a shaper). */
export const joinArabicCells = <T extends Cluster>(clusters: readonly T[]): T[] => {
    const { forms, lamAlef } = formTables();
    const type = (c: T | undefined) => (c ? joiningType(baseOf(c)) : 'U');
    /** Whether `c` joins towards the following letter. */
    const joinsForward = (c: T | undefined) => Boolean(c) && !endsWith(c, ZWNJ) && (['D', 'C'].includes(type(c)) || endsWith(c, ZWJ));
    const out: T[] = [];
    for (let i = 0; i < clusters.length; i += 1) {
        const c = clusters[i]!;
        const base = baseOf(c);
        const t = type(c);
        if (t !== 'D' && t !== 'R') {
            out.push(c);
            continue;
        }
        const prevJoins = joinsForward(clusters[i - 1]);
        const marks = withoutJoiners(c.g.slice(base.length));
        const next = clusters[i + 1];
        if (base === LAM && next && lamAlef.has(baseOf(next))) {
            const lig = lamAlef.get(baseOf(next))!;
            out.push({ ...c, g: (prevJoins ? lig.fina : lig.isol) + marks + withoutJoiners(next.g.slice(baseOf(next).length)), w: c.w + next.w, word: true });
            i += 1;
            continue;
        }
        const nextJoins = t === 'D' && !endsWith(c, ZWNJ) && (['D', 'R', 'C'].includes(type(next)) || endsWith(c, ZWJ));
        const f = forms.get(base)!;
        let form = f.isol;
        if (t === 'D') form = (prevJoins && nextJoins ? f.medi : prevJoins ? f.fina : nextJoins ? f.init : f.isol) ?? f.isol;
        else if (prevJoins) form = f.fina ?? f.isol;
        out.push({ ...c, g: form + marks, ...(marks ? { word: true } : {}) });
    }
    return out;
};

const isArabicPart = (c: Cluster) => ARABIC.test(c.g) || c.g === TATWEEL || c.g === ZWJ || c.g === ZWNJ;

/** Strategy B (the default): consecutive Arabic clusters merged into word clusters, for a shaper. */
export const mergeArabicWords = <T extends Cluster>(clusters: readonly T[]): T[] => {
    const out: T[] = [];
    for (const c of clusters) {
        const last = out.at(-1);
        if (last?.word && /^\p{P}$/u.test(c.g) && /\p{scx=Arabic}/u.test(c.g)) {
            // Arabic punctuation (، ؛ ؟ ۔) belongs to the word before it.
            last.g += c.g;
            last.w += c.w;
        } else if (last?.word && isArabicPart(c) && !/\p{Nd}/u.test(c.g)) {
            // Never digits: a shaper would order them right to left; their order is the bidi step's.
            last.g += c.g;
            last.w += c.w;
        } else if (isArabicPart(c) && /\p{L}/u.test(c.g)) out.push({ ...c, word: true });
        else out.push(c);
    }
    return out;
};
