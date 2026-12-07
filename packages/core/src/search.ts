import { lineText } from './text';
import type { SettledLine } from './player';
import type { Line, Span } from './types';

/*
  Search through a session (docs/design/player-controls.md): every line the replay settles, not only what has played,
  so a reader can find what's still ahead. Framework-free: the React player and the Web Component both drive it, and
  both draw its marks with `markLine`.

    const search = new TranscriptSearch(player, { expandable: true });
    search.set({ query: 'npm test' });
    const match = search.step(1); // the first match: seek to match.at if its line isn't drawn yet
*/

/** Messages: the user's prompts and the assistant's text. Everything: all the player can show. */
export type SearchScope = 'messages' | 'everything';

export interface SearchQuery {
    query: string;
    /** Default `'everything'`. */
    scope?: SearchScope;
    matchCase?: boolean;
    wholeWord?: boolean;
    /** The query is a regular expression (JavaScript's, with the `u` flag). */
    regex?: boolean;
}

export interface SearchMatch {
    /** The line's index in `frame.committed`; for a match inside a collapsed block, the block's first line. */
    line: number;
    /** For a match inside a collapsed block: its line's index in the block's `expand()` lines. */
    sub?: number;
    /** Where the match is in the line's text (`searchText`), in UTF-16 code units. */
    start: number;
    end: number;
    /** The playback position at which the line is committed: `seek(at)` shows it. */
    at: number;
}

/** A match's range in its line, and whether it's the one the reader is on. */
export interface MarkRange {
    start: number;
    end: number;
    current: boolean;
}

export interface TranscriptSearchOptions {
    /**
     * The player expands blocks (the Terminal's `expandable`, default true): Everything searches a collapsed block's
     * full lines, since the reader can open them. Without it, only the short lines are there to see.
     */
    expandable?: boolean;
    /** At most this many matches (default 10,000); `truncated` says when there were more. */
    limit?: number;
}

/** What `TranscriptSearch` reads: a `Player`, or anything with its settled lines. */
export interface SettledLinesSource {
    settledLines(): readonly SettledLine[];
}

/** A line's text as search sees it: its spans, and for a tool call `Name(argument)`, as the screen reader list reads it. */
export const searchText = (line: Line): string => {
    const text = lineText(line);
    if (line.kind === 'tool' && line.tool) return text ? `${line.tool.name}(${text})` : line.tool.name;
    return text;
};

/** The key a drawn line has in the marks: its index in `frame.committed`, and `x<sub>` for a block's full line. */
export const markKey = (line: number, sub?: number): string => (sub === undefined ? `${line}` : `${line}x${sub}`);

/** Arabic vowel marks (harakat, the superscript alef) and the tatweel: plain search skips them. */
const ARABIC_MARKS = '[\\u064B-\\u065F\\u0670\\u0640]';
const ARABIC_MARKS_RE = /[ً-ٰٟـ]/gu;
/** What a word is made of, in any script (`\b` knows only ASCII). */
const WORD = '[\\p{L}\\p{M}\\p{N}_]';
/** The characters a `u`-flag pattern lets (and needs) a backslash before. */
const SYNTAX = /[\\^$.*+?()[\]{}|/]/g;

const MESSAGE_KINDS = new Set<Line['kind']>(['prompt', 'text']);

/** The pattern for a query, or an error message; undefined for an empty query. */
export const searchPattern = (query: SearchQuery): RegExp | { error: string } | undefined => {
    let source: string;
    if (query.regex) {
        if (!query.query) return undefined;
        source = query.query;
    } else {
        const chars = [...query.query.replace(ARABIC_MARKS_RE, '')];
        if (!chars.length) return undefined;
        source = chars.map((char) => char.replace(SYNTAX, '\\$&')).join(`${ARABIC_MARKS}*`);
        // The last letter keeps its marks too.
        source += `${ARABIC_MARKS}*`;
    }
    if (query.wholeWord) source = `(?<!${WORD})(?:${source})(?!${WORD})`;
    try {
        return new RegExp(source, query.matchCase ? 'gu' : 'giu');
    } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
    }
};

/** Where `pattern` matches `text`; zero-length matches are skipped. */
const findAll = (pattern: RegExp, text: string, found: (start: number, end: number) => boolean): void => {
    pattern.lastIndex = 0;
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
        if (match[0] === '') {
            // Step over the whole code point, so a surrogate pair isn't split.
            pattern.lastIndex += (text.codePointAt(match.index) ?? 0) > 0xffff ? 2 : 1;
            if (pattern.lastIndex > text.length) return;
            continue;
        }
        if (!found(match.index, match.index + match[0].length)) return;
    }
};

export class TranscriptSearch {
    private readonly source: SettledLinesSource;
    private readonly expandable: boolean;
    private readonly limit: number;
    private query: SearchQuery = { query: '' };
    private pattern: RegExp | undefined;
    private found: SearchMatch[] = [];
    private byKey = new Map<string, MarkRange[]>();
    private texts = new Map<string, string>();
    /** How many settled lines have been searched, and the collapsed block being skipped (its full lines were searched). */
    private scanned = 0;
    private skipBlock: string | undefined;
    private currentIndex: number | undefined;

    /** The pattern's error (an invalid regular expression), if any. */
    error: string | undefined;
    /** There were more matches than `limit`. */
    truncated = false;

    constructor(source: SettledLinesSource, options: TranscriptSearchOptions = {}) {
        this.source = source;
        this.expandable = options.expandable ?? true;
        this.limit = options.limit ?? 10_000;
    }

    /** A new query: the matches start over, and there's no current one. */
    set(query: SearchQuery): void {
        this.query = { ...query };
        this.found = [];
        this.byKey = new Map();
        this.texts = new Map();
        this.scanned = 0;
        this.skipBlock = undefined;
        this.currentIndex = undefined;
        this.truncated = false;
        this.error = undefined;
        const pattern = searchPattern(this.query);
        if (pattern && !(pattern instanceof RegExp)) this.error = pattern.error;
        this.pattern = pattern instanceof RegExp ? pattern : undefined;
        this.refresh();
    }

    /** The log grew: search the lines settled since. The matches found so far, and the current one, stay. Says whether any were added. */
    refresh(): boolean {
        const lines = this.source.settledLines();
        const before = this.found.length;
        if (!this.pattern) {
            this.scanned = lines.length;
            return false;
        }
        const everything = this.query.scope !== 'messages';
        while (this.scanned < lines.length && !this.truncated) {
            const { line, index, at } = lines[this.scanned]!;
            this.scanned += 1;
            if (!everything) {
                if (MESSAGE_KINDS.has(line.kind)) this.searchLine(line, index, undefined, at);
                continue;
            }
            if (line.block !== undefined && line.block === this.skipBlock) continue;
            this.skipBlock = undefined;
            if (this.expandable && line.expand && line.block !== undefined) {
                this.skipBlock = line.block;
                line.expand().forEach((full, sub) => this.searchLine(full, index, sub, at));
                continue;
            }
            this.searchLine(line, index, undefined, at);
        }
        return this.found.length > before;
    }

    private searchLine(line: Line, index: number, sub: number | undefined, at: number) {
        if (this.truncated || !this.pattern) return;
        const text = searchText(line);
        if (!text) return;
        const key = markKey(index, sub);
        findAll(this.pattern, text, (start, end) => {
            if (this.found.length >= this.limit) {
                this.truncated = true;
                return false;
            }
            this.found.push(sub === undefined ? { line: index, start, end, at } : { line: index, sub, start, end, at });
            let ranges = this.byKey.get(key);
            if (!ranges) {
                ranges = [];
                this.byKey.set(key, ranges);
                this.texts.set(key, text);
            }
            ranges.push({ start, end, current: false });
            return true;
        });
    }

    /** The matches, in the session's order. */
    get matches(): readonly SearchMatch[] {
        return this.found;
    }

    /** The index (in `matches`) of the match the reader is on. */
    get current(): number | undefined {
        return this.currentIndex;
    }

    get currentMatch(): SearchMatch | undefined {
        return this.currentIndex === undefined ? undefined : this.found[this.currentIndex];
    }

    /** Go to the next match (1) or the previous one (-1), wrapping around; with none current, the first or the last. */
    step(direction: 1 | -1): SearchMatch | undefined {
        const count = this.found.length;
        if (!count) return undefined;
        const from = this.currentIndex;
        this.currentIndex = from === undefined ? (direction > 0 ? 0 : count - 1) : (from + direction + count) % count;
        return this.found[this.currentIndex];
    }

    /** The matches in one drawn line (`markKey`), the current one flagged; undefined when it has none. */
    marks(key: string): readonly MarkRange[] | undefined {
        const ranges = this.byKey.get(key);
        if (!ranges) return undefined;
        const current = this.currentMatch;
        if (!current || markKey(current.line, current.sub) !== key) return ranges;
        return ranges.map((range) => (range.start === current.start ? { ...range, current: true } : range));
    }

    /** The text of a match's line, as searched (for the screen reader's announcement). */
    lineText(match: SearchMatch): string {
        return this.texts.get(markKey(match.line, match.sub)) ?? '';
    }
}

/** A run of a line's text, marked when it's part of a match. */
export interface MarkedSpan extends Span {
    mark?: 'match' | 'current';
}

/** Splits spans at the ranges' edges (offsets counted from `offset`), marking the pieces inside a range. */
const markSpans = (spans: readonly Span[], ranges: readonly MarkRange[], offset: number): MarkedSpan[] => {
    const out: MarkedSpan[] = [];
    let at = offset;
    for (const span of spans) {
        const end = at + span.text.length;
        let cut = at;
        const edges = new Set<number>();
        for (const range of ranges) {
            if (range.start > at && range.start < end) edges.add(range.start);
            if (range.end > at && range.end < end) edges.add(range.end);
        }
        for (const edge of [...edges, end].sort((a, b) => a - b)) {
            if (edge <= cut) continue;
            const range = ranges.find((item) => item.start <= cut && item.end > cut);
            const piece: MarkedSpan = { ...span, text: span.text.slice(cut - at, edge - at) };
            if (range) piece.mark = range.current ? 'current' : 'match';
            out.push(piece);
            cut = edge;
        }
        at = end;
    }
    return out;
};

/**
 * A line's spans with its matches marked, as a renderer draws them. For a tool line, `name` is the tool's name
 * (marked too: search reads `Name(argument)`); `spans` is the argument. Without ranges, the line's own spans.
 */
export const markLine = (line: Line, ranges: readonly MarkRange[] | undefined): { name?: MarkedSpan[]; spans: readonly MarkedSpan[] } => {
    const isTool = line.kind === 'tool' && line.tool !== undefined;
    if (!ranges?.length) return isTool ? { name: [{ text: line.tool!.name }], spans: line.spans } : { spans: line.spans };
    if (!isTool) return { spans: markSpans(line.spans, ranges, 0) };
    const name = line.tool!.name;
    return { name: markSpans([{ text: name }], ranges, 0), spans: markSpans(line.spans, ranges, name.length + 1) };
};
