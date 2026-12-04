import { DROP_NAMES, DROPPERS, DROPS, type Drop } from './drops';
import { EMAIL_RULE, HOME_RULE, looksSecret, looksSecretName, SECRET_RULES, type SecretRule } from './rules';
import { timeStub, viewableRecord } from './viewable';

export { DROPS, type Drop } from './drops';

/*
  The redactor: one session log, line by line (docs/design/redaction.md).

  Each line is a JSON record. Every string value in it is masked (object keys
  are left alone), and a line that changed is written back as JSON, so it
  stays valid: a match can't cut through an escape sequence. A line where
  nothing matched comes out byte for byte as it went in. A line that isn't
  JSON is masked as plain text.

  Options take things out before masking: `viewableOnly` keeps only the
  records and fields a reader of the session needs (viewable.ts), and `drop`
  empties thinking, images, tool results or tool inputs (drops.ts). A record
  the options drop comes back as `''`.

  A match becomes `[redacted: <rule> N]`: the same value gets the same N
  throughout the redactor's life, so a key that turns up five times reads as
  one key. Platform-neutral: no Node APIs, so a browser can run it too.
*/

export interface RedactOptions {
    /** The secret rules (default: all of `SECRET_RULES`). */
    rules?: readonly SecretRule[];
    /** The user's own patterns (a RegExp, or its source as a string): every match is masked, marked `custom`. */
    masks?: readonly (RegExp | string)[];
    /** Also mask email addresses (`--emails`). */
    emails?: boolean;
    /** Show home folders as `~` (`--home`). */
    home?: boolean;
    /** Values never masked, exactly as matched: a rule's false alarms. */
    keep?: Iterable<string>;
    /** Keep only the records and fields the player and the stats read (`--viewable-only`). */
    viewableOnly?: boolean;
    /** What to take out: `thinking`, `images`, `tool-results`, `tool-inputs`. */
    drop?: readonly Drop[];
    /** Record each masked value, for `findings()` (it holds the values in memory). */
    findings?: boolean;
}

/** What the options took out: records of a type (`session-owner records`), or `thinking blocks`, `images`, …. */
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

/** A masked value, once, with where it first occurs. */
export interface Finding {
    rule: string;
    /** What replaced it: `[redacted: github-token 1]`, or `~` for a home folder. */
    marker: string;
    /** The value itself, as it was in the log. */
    value: string;
    /** How many times it was masked. */
    count: number;
    /** Its first occurrence: the output line (0-based), the record's uuid if it has one, and the text around it, masked. */
    first: { line: number; uuid?: string; context: string };
}

export interface Redactor {
    /** One log line (without its newline): the line redacted, or `''` when the options drop its record. */
    line(text: string): string;
    /** Any text: masked as it is. */
    text(text: string): string;
    /** What has been masked so far, per rule (rules with no match left out), in rule order. */
    summary(): RuleCount[];
    /** What the options took out so far: dropped records by type (most first), then what `drop` took out. */
    removed(): RemovedCount[];
    /** Each value masked so far, in order of first occurrence (with `findings: true`; otherwise empty). */
    findings(): Finding[];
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

/** Text as a pattern that matches exactly it: for masking a value the user picked. */
export const exactPattern = (text: string): string => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');

/** How much text a finding's context shows on each side of the marker. */
const CONTEXT = 40;

export const createRedactor = (options: RedactOptions = {}): Redactor => {
    const rules = [
        ...(options.rules ?? SECRET_RULES),
        ...(options.emails ? [EMAIL_RULE] : []),
        ...(options.home ? [HOME_RULE] : []),
        ...(options.masks ?? []).map(customRule),
    ];
    const keep = new Set(options.keep ?? []);
    for (const drop of options.drop ?? []) if (!DROPS.includes(drop)) throw new Error(`Can't drop ${String(drop)}: only ${DROPS.join(', ')}`);
    const drops = DROPS.filter((drop) => options.drop?.includes(drop));

    // Per rule: each distinct value's number, and how many matches.
    const seen = new Map<string, Map<string, number>>();
    const matches = new Map<string, number>();
    const droppedRecords = new Map<string, number>();
    const dropped = new Map<Drop, number>();
    const findings = new Map<string, Finding>();
    /** Findings first seen in the string being masked: their context is cut once it is masked. */
    let fresh: Finding[] = [];
    /** Where the redactor is: the output line, and the record's uuid. */
    let outLine = 0;
    let uuid: string | undefined;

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

    /** What replaces a value a rule matched, counted (and recorded, with `findings`). */
    const replacement = (rule: SecretRule, value: string): string => {
        let values = seen.get(rule.id);
        if (!values) seen.set(rule.id, (values = new Map()));
        let n = values.get(value);
        if (n === undefined) values.set(value, (n = values.size + 1));
        matches.set(rule.id, (matches.get(rule.id) ?? 0) + 1);
        const marker = rule.replace ? rule.replace(value) : `[redacted: ${rule.id} ${n}]`;
        if (options.findings) {
            const key = `${rule.id}\u0000${value}`;
            const known = findings.get(key);
            if (known) known.count += 1;
            else {
                const finding: Finding = { rule: rule.id, marker, value, count: 1, first: { line: outLine, uuid, context: '' } };
                findings.set(key, finding);
                fresh.push(finding);
            }
        }
        return marker;
    };

    const text = (input: string): string => {
        let out = input;
        for (const rule of rules) {
            rule.pattern.lastIndex = 0;
            if (!rule.pattern.test(out)) continue;
            rule.pattern.lastIndex = 0;
            out = out.replace(rule.pattern, (match: string, ...groups: unknown[]) => {
                if (!rule.context) return keep.has(match) ? match : replacement(rule, match);
                const before = String(groups[0] ?? '');
                const secret = String(groups[1] ?? '');
                if (!looksSecret(secret) || (rule.named && !looksSecretName(before)) || keep.has(secret)) return match;
                return before + replacement(rule, secret) + match.slice(before.length + secret.length);
            });
        }
        // The context of what was first found here, as masked.
        for (const finding of fresh) {
            const at = Math.max(0, out.indexOf(finding.marker));
            const start = Math.max(0, at - CONTEXT);
            const end = Math.min(out.length, at + finding.marker.length + CONTEXT);
            finding.first.context = `${start > 0 ? '…' : ''}${out.slice(start, end).replace(/\s+/g, ' ')}${end < out.length ? '…' : ''}`;
        }
        fresh = [];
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

    const redactLine = (input: string): string => {
        if (input.trim() === '') return input;
        let record: unknown;
        try {
            record = JSON.parse(input);
        } catch {
            uuid = undefined;
            return options.viewableOnly ? dropRecord('lines that are not records') : text(input);
        }
        if (!record || typeof record !== 'object' || Array.isArray(record)) {
            uuid = undefined;
            if (options.viewableOnly) return dropRecord('lines that are not records');
            const next = walk(record);
            return next === record ? input : JSON.stringify(next);
        }
        let json = record as Record<string, unknown>;
        uuid = typeof json.uuid === 'string' ? json.uuid : undefined;
        let shaped = false;
        if (options.viewableOnly) {
            const kept = viewableRecord(json);
            if (!kept) return dropRecord(typeof json.type === 'string' ? `${json.type} records` : 'records without a type', json);
            const time = timeOf(kept);
            if (time) wrote(time.ms);
            json = kept;
            shaped = true;
        }
        for (const drop of drops) {
            const count = DROPPERS[drop](json);
            if (count > 0) {
                dropped.set(drop, (dropped.get(drop) ?? 0) + count);
                shaped = true;
            }
        }
        const next = walk(json);
        return next === record && !shaped ? input : JSON.stringify(next);
    };

    return {
        text,
        line(input) {
            const out = redactLine(input);
            // The output line this was, for the next findings: a dropped record writes none.
            if (out !== '' || input.trim() === '') outLine += 1;
            return out;
        },
        summary() {
            const ids = [...new Set(rules.map((rule) => rule.id))];
            return ids.flatMap((rule) => (matches.has(rule) ? [{ rule, matches: matches.get(rule)!, values: seen.get(rule)!.size }] : []));
        },
        removed() {
            const records = [...droppedRecords].sort((a, b) => b[1] - a[1]).map(([what, count]) => ({ what, count }));
            return [...records, ...drops.flatMap((drop) => (dropped.has(drop) ? [{ what: DROP_NAMES[drop], count: dropped.get(drop)! }] : []))];
        },
        findings() {
            return [...findings.values()];
        },
        end() {
            const late = lateDropped;
            lateDropped = undefined;
            if (!late || (lastOut !== undefined && late.ms <= lastOut)) return '';
            outLine += 1;
            return stub(late);
        },
    };
};

/** A whole log at once (lines split on `\n`): the redacted log, what was masked, what the options took out, and the findings. */
export const redactLog = (log: string, options?: RedactOptions): { log: string; summary: RuleCount[]; removed: RemovedCount[]; findings: Finding[] } => {
    const redactor = createRedactor(options);
    const out: string[] = [];
    for (const line of log.split('\n')) {
        const next = redactor.line(line);
        // A dropped record leaves no line; a blank line stays (a log's last newline among them).
        if (next !== '' || line.trim() === '') out.push(next);
    }
    const last = redactor.end();
    if (last) {
        // Before the log's last newline, if it has one.
        if (out.at(-1) === '') out.splice(-1, 0, last);
        else out.push(last);
    }
    return { log: out.join('\n'), summary: redactor.summary(), removed: redactor.removed(), findings: redactor.findings() };
};
