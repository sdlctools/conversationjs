import { looksSecret, looksSecretName, SECRET_RULES, type SecretRule } from './rules';
import { dropThinking, timeStub, viewableRecord } from './viewable';

/*
  The redactor: one session log, line by line (docs/design/redaction.md).

  Each line is a JSON record. Every string value in it is masked (object keys
  are left alone), and a line that changed is written back as JSON, so it
  stays valid: a match can't cut through an escape sequence. A line where
  nothing matched comes out byte for byte as it went in. A line that isn't
  JSON is masked as plain text.

  Two options take things out before masking: `viewableOnly` keeps only
  the records and fields a reader of the session needs (viewable.ts), and
  `drop: ['thinking']` empties the thinking blocks. A record the options
  drop comes back as `''`.

  A match becomes `[redacted: <rule> N]`: the same value gets the same N
  throughout the redactor's life, so a key that turns up five times reads as
  one key. Platform-neutral: no Node APIs, so a browser can run it too.
*/

export interface RedactOptions {
    /** The secret rules (default: all of `SECRET_RULES`). */
    rules?: readonly SecretRule[];
    /** The user's own patterns (a RegExp, or its source as a string): every match is masked, marked `custom`. */
    masks?: readonly (RegExp | string)[];
    /** Keep only the records and fields the player and the stats read (`--viewable-only`). */
    viewableOnly?: boolean;
    /** Content to take out: `thinking` empties thinking blocks, keeping them in place. */
    drop?: readonly Drop[];
}

/** What `drop` can take out. */
export type Drop = 'thinking';
export const DROPS: readonly Drop[] = ['thinking'];

/** What the options took out: records of a type (`session-owner records`), or `thinking blocks` emptied. */
export interface RemovedCount {
    what: string;
    count: number;
}

export interface RuleCount {
    rule: string;
    /** How many matches were masked. */
    matches: number;
    /** How many different values they were. */
    values: number;
}

export interface Redactor {
    /** One log line (without its newline): the line redacted, or `''` when the options drop its record. */
    line(text: string): string;
    /** Any text: masked as it is. */
    text(text: string): string;
    /** What has been masked so far, per rule (rules with no match left out), in rule order. */
    summary(): RuleCount[];
    /** What the options took out so far: dropped records by type (most first), then emptied thinking blocks. */
    removed(): RemovedCount[];
    /** The log has ended: the last line the options add (`''` for none). See `viewableOnly`'s time stubs. */
    end(): string;
}

/** A user's pattern, compiled global. Throws on an invalid regular expression. */
export const customRule = (mask: RegExp | string): SecretRule => {
    const pattern = typeof mask === 'string' ? new RegExp(mask, 'g') : new RegExp(mask.source, mask.flags.includes('g') ? mask.flags : `${mask.flags}g`);
    if (pattern.test('')) throw new Error(`The pattern ${pattern.source} matches empty text`);
    pattern.lastIndex = 0;
    return { id: 'custom', description: `matches of ${pattern.source}`, pattern };
};

export const createRedactor = (options: RedactOptions = {}): Redactor => {
    const rules = [...(options.rules ?? SECRET_RULES), ...(options.masks ?? []).map(customRule)];
    // Per rule: each distinct value's number, and how many matches.
    const seen = new Map<string, Map<string, number>>();
    const matches = new Map<string, number>();
    const droppedRecords = new Map<string, number>();
    let emptiedThinking = 0;
    // The session's time span outlives the records dropped (stats' wall clock, a last turn's end): the earliest and
    // latest times written, and the latest dropped, for a stub that carries only a time.
    let firstOut: number | undefined;
    let lastOut: number | undefined;
    let lateDropped: { ms: number; timestamp: string } | undefined;
    const timeOf = (record: unknown): { ms: number; timestamp: string } | undefined => {
        const timestamp = (record as { timestamp?: unknown }).timestamp;
        const ms = typeof timestamp === 'string' ? Date.parse(timestamp) : Number.NaN;
        return Number.isFinite(ms) ? { ms, timestamp: timestamp as string } : undefined;
    };
    const wrote = (ms: number) => {
        if (firstOut === undefined || ms < firstOut) firstOut = ms;
        if (lastOut === undefined || ms > lastOut) lastOut = ms;
    };
    const stub = (time: { ms: number; timestamp: string }) => {
        wrote(time.ms);
        return JSON.stringify(timeStub(time.timestamp));
    };
    /** A record the options drop: counted, and its time kept when it starts the session (later ones wait for `end`). */
    const dropRecord = (what: string, record?: unknown): string => {
        droppedRecords.set(what, (droppedRecords.get(what) ?? 0) + 1);
        const time = record === undefined ? undefined : timeOf(record);
        if (!time) return '';
        if (firstOut === undefined || time.ms < firstOut) return stub(time);
        if (!lateDropped || time.ms > lateDropped.ms) lateDropped = time;
        return '';
    };
    const thinking = options.drop?.includes('thinking') ?? false;
    for (const drop of options.drop ?? []) if (!DROPS.includes(drop)) throw new Error(`Can't drop ${String(drop)}: only ${DROPS.join(', ')}`);

    const marker = (rule: string, value: string): string => {
        let values = seen.get(rule);
        if (!values) seen.set(rule, (values = new Map()));
        let n = values.get(value);
        if (n === undefined) values.set(value, (n = values.size + 1));
        matches.set(rule, (matches.get(rule) ?? 0) + 1);
        return `[redacted: ${rule} ${n}]`;
    };

    const text = (input: string): string => {
        let out = input;
        for (const rule of rules) {
            rule.pattern.lastIndex = 0;
            if (!rule.pattern.test(out)) continue;
            rule.pattern.lastIndex = 0;
            out = out.replace(rule.pattern, (match: string, ...groups: unknown[]) => {
                if (!rule.context) return marker(rule.id, match);
                const keep = String(groups[0] ?? '');
                const secret = String(groups[1] ?? '');
                if (!looksSecret(secret) || (rule.named && !looksSecretName(keep))) return match;
                return keep + marker(rule.id, secret) + match.slice(keep.length + secret.length);
            });
        }
        return out;
    };

    // Masks every string in a parsed value; returns the same object when nothing changed.
    const walk = (value: unknown): unknown => {
        if (typeof value === 'string') return text(value);
        if (Array.isArray(value)) {
            let changed: unknown[] | undefined;
            value.forEach((item, index) => {
                const next = walk(item);
                if (next !== item) (changed ??= [...value])[index] = next;
            });
            return changed ?? value;
        }
        if (value && typeof value === 'object') {
            let changed: Record<string, unknown> | undefined;
            for (const [key, item] of Object.entries(value)) {
                const next = walk(item);
                if (next !== item) (changed ??= { ...(value as Record<string, unknown>) })[key] = next;
            }
            return changed ?? value;
        }
        return value;
    };

    return {
        text,
        line(input) {
            if (input.trim() === '') return input;
            let record: unknown;
            try {
                record = JSON.parse(input);
            } catch {
                return options.viewableOnly ? dropRecord('lines that are not records') : text(input);
            }
            let shaped = false;
            if (record && typeof record === 'object' && !Array.isArray(record)) {
                if (options.viewableOnly) {
                    const kept = viewableRecord(record as Record<string, unknown>);
                    if (!kept) {
                        const type = (record as { type?: unknown }).type;
                        return dropRecord(typeof type === 'string' ? `${type} records` : 'records without a type', record);
                    }
                    const time = timeOf(kept);
                    if (time) wrote(time.ms);
                    record = kept;
                    shaped = true;
                }
                if (thinking) {
                    const emptied = dropThinking(record as Record<string, unknown>);
                    emptiedThinking += emptied;
                    shaped ||= emptied > 0;
                }
            } else if (options.viewableOnly) {
                return dropRecord('lines that are not records');
            }
            const next = walk(record);
            return next === record && !shaped ? input : JSON.stringify(next);
        },
        summary() {
            const ids = [...new Set(rules.map((rule) => rule.id))];
            return ids.flatMap((rule) => (matches.has(rule) ? [{ rule, matches: matches.get(rule)!, values: seen.get(rule)!.size }] : []));
        },
        removed() {
            const records = [...droppedRecords].sort((a, b) => b[1] - a[1]).map(([what, count]) => ({ what, count }));
            return emptiedThinking ? [...records, { what: 'thinking blocks', count: emptiedThinking }] : records;
        },
        end() {
            const late = lateDropped;
            lateDropped = undefined;
            return late && (lastOut === undefined || late.ms > lastOut) ? stub(late) : '';
        },
    };
};

/** A whole log at once (lines split on `\n`): the redacted log, what was masked, and what the options took out. */
export const redactLog = (log: string, options?: RedactOptions): { log: string; summary: RuleCount[]; removed: RemovedCount[] } => {
    const redactor = createRedactor(options);
    const lines = log.split('\n').map((line) => [line, redactor.line(line)] as const);
    // A dropped record leaves no line; a blank line stays (a log's last newline among them).
    const out = lines.filter(([line, next]) => next !== '' || line.trim() === '').map(([, next]) => next);
    const last = redactor.end();
    if (last) {
        // Before the log's last newline, if it has one.
        if (out.at(-1) === '') out.splice(-1, 0, last);
        else out.push(last);
    }
    return { log: out.join('\n'), summary: redactor.summary(), removed: redactor.removed() };
};
