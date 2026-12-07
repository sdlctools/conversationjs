import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TranscriptSearch, type MarkRange, type SearchMatch, type SearchScope } from '@conversationjs/core';
import { TERMINAL_DEFAULTS } from './defaults';
import type { TranscriptPlayerControls } from './useTranscriptPlayer';

/*
  Search through a playing session (docs/design/player-controls.md): core's TranscriptSearch on the controls' player,
  with the bar's state. `go()` steps to a match and pauses there; when the match isn't drawn yet (it hasn't played,
  or it's above the lines the terminal keeps), it seeks first. `TranscriptPlayer` uses it with `showControls`; a page
  building its own controls can too, and give `search` to its `Terminal`.
*/

export interface UseTranscriptSearchOptions {
    /** The terminal's options that decide what it draws; pass the same as to the `Terminal`. */
    expandable?: boolean;
    scrollback?: boolean;
    rows?: number;
    maxScrollback?: number;
    /** How long typing waits before searching, in ms (default 150). */
    delay?: number;
}

/** A match to bring into view: its block opened and its line scrolled to. A new `seq` asks again for the same match. */
export interface SearchReveal {
    line: number;
    sub?: number;
    seq: number;
}

/** What a `Terminal` needs to draw the matches: give it `search` while the bar is open. */
export interface TerminalSearch {
    /** The matches in one drawn line (`markKey`). */
    marks(key: string): readonly MarkRange[] | undefined;
    reveal?: SearchReveal;
    /** Changes whenever the matches or the current one do. */
    version: number;
}

export interface TranscriptSearchControls {
    open: boolean;
    setOpen(open: boolean): void;
    query: string;
    setQuery(query: string): void;
    scope: SearchScope;
    setScope(scope: SearchScope): void;
    matchCase: boolean;
    setMatchCase(on: boolean): void;
    wholeWord: boolean;
    setWholeWord(on: boolean): void;
    regex: boolean;
    setRegex(on: boolean): void;
    matches: readonly SearchMatch[];
    /** The index of the match the reader is on. */
    current: number | undefined;
    /** The pattern's error (an invalid regular expression). */
    error: string | undefined;
    /** More matches than the search keeps. */
    truncated: boolean;
    /** Go to the next match (1) or the previous one (-1), and pause there. */
    go(direction: 1 | -1): void;
    /** For the `Terminal`: the marks and the match to reveal. */
    terminal: TerminalSearch;
    /** What a screen reader hears: the count, or the current match and its line. */
    announcement: string;
}

/** The text the bar shows beside the field: "3 of 12", "12 matches", "No matches", or the pattern's error. */
export const searchCountText = (
    search: { matches: readonly unknown[]; current: number | undefined; truncated: boolean; error: string | undefined },
    query: string,
): string => {
    if (search.error) return search.error;
    if (!query) return '';
    const total = `${search.matches.length.toLocaleString('en')}${search.truncated ? '+' : ''}`;
    if (!search.matches.length) return 'No matches';
    return search.current === undefined ? `${total} ${search.matches.length === 1 ? 'match' : 'matches'}` : `${search.current + 1} of ${total}`;
};

export const useTranscriptSearch = (controls: TranscriptPlayerControls, options: UseTranscriptSearchOptions = {}): TranscriptSearchControls => {
    const {
        expandable = TERMINAL_DEFAULTS.expandable,
        scrollback = TERMINAL_DEFAULTS.scrollback,
        rows = TERMINAL_DEFAULTS.rows,
        maxScrollback = TERMINAL_DEFAULTS.maxScrollback,
        delay = 150,
    } = options;
    const { player, frame, pause, seek } = controls;
    const search = useMemo(() => (player ? new TranscriptSearch(player, { expandable }) : undefined), [player, expandable]);

    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [scope, setScope] = useState<SearchScope>('everything');
    const [matchCase, setMatchCase] = useState(false);
    const [wholeWord, setWholeWord] = useState(false);
    const [regex, setRegex] = useState(false);
    const [version, setVersion] = useState(0);
    const [reveal, setReveal] = useState<SearchReveal | undefined>(undefined);
    const [announcement, setAnnouncement] = useState('');
    const bump = useCallback(() => setVersion((value) => value + 1), []);
    // Only ever grows: a new search clears the reveal, and its first match must not look like one already revealed.
    const revealSeq = useRef(0);

    // A new query (after a pause in the typing), new options, or a new player: search again.
    useEffect(() => {
        if (!search) return undefined;
        const run = () => {
            search.set({ query, scope, matchCase, wholeWord, regex });
            setReveal(undefined);
            bump();
            setAnnouncement(searchCountText(search, query));
        };
        if (!query) {
            run();
            return undefined;
        }
        const timer = setTimeout(run, delay);
        return () => clearTimeout(timer);
    }, [search, query, scope, matchCase, wholeWord, regex, delay, bump]);

    // The log grows: its new lines are searched, the current match stays.
    useEffect(() => {
        if (!search || !player) return undefined;
        return player.subscribe(() => {
            if (search.refresh()) bump();
        });
    }, [search, player, bump]);

    const go = useCallback(
        (direction: 1 | -1) => {
            if (!search || !player) return;
            const match = search.step(direction);
            if (!match) return;
            pause();
            // Drawn: settled, and within the lines the terminal keeps (as Terminal counts them).
            const keep = scrollback ? maxScrollback : rows;
            const from = Math.max(0, frame.committedCount - Math.max(0, keep - frame.transient.length));
            if (match.line < from || match.line >= frame.committedCount) seek(match.at);
            revealSeq.current += 1;
            setReveal({ line: match.line, sub: match.sub, seq: revealSeq.current });
            bump();
            const text = search.lineText(match);
            setAnnouncement(`${searchCountText(search, query)}: ${text}`);
        },
        [search, player, pause, seek, frame, scrollback, maxScrollback, rows, bump, query],
    );

    const terminal = useMemo<TerminalSearch>(
        () => ({ marks: (key: string) => search?.marks(key), reveal, version }),
        // `version` changes whenever the search does.
        [search, reveal, version],
    );

    return {
        open,
        setOpen,
        query,
        setQuery,
        scope,
        setScope,
        matchCase,
        setMatchCase,
        wholeWord,
        setWholeWord,
        regex,
        setRegex,
        matches: search?.matches ?? [],
        current: search?.current,
        error: search?.error,
        truncated: search?.truncated ?? false,
        go,
        terminal,
        announcement,
    };
};
