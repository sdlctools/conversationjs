import { looksSecret, looksSecretName, SECRET_RULES, type SecretRule } from './rules';

/*
  The redactor: one session log, line by line (docs/design/redaction.md).

  Each line is a JSON record. Every string value in it is masked (object keys
  are left alone), and a line that changed is written back as JSON, so it
  stays valid: a match can't cut through an escape sequence. A line where
  nothing matched comes out byte for byte as it went in. A line that isn't
  JSON is masked as plain text.

  A match becomes `[redacted: <rule> N]`: the same value gets the same N
  throughout the redactor's life, so a key that turns up five times reads as
  one key. Platform-neutral: no Node APIs, so a browser can run it too.
*/

export interface RedactOptions {
    /** The secret rules (default: all of `SECRET_RULES`). */
    rules?: readonly SecretRule[];
    /** The user's own patterns (a RegExp, or its source as a string): every match is masked, marked `custom`. */
    masks?: readonly (RegExp | string)[];
}

export interface RuleCount {
    rule: string;
    /** How many matches were masked. */
    matches: number;
    /** How many different values they were. */
    values: number;
}

export interface Redactor {
    /** One log line (without its newline): the line redacted. */
    line(text: string): string;
    /** Any text: masked as it is. */
    text(text: string): string;
    /** What has been masked so far, per rule (rules with no match left out), in rule order. */
    summary(): RuleCount[];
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
                return text(input);
            }
            const next = walk(record);
            return next === record ? input : JSON.stringify(next);
        },
        summary() {
            const ids = [...new Set(rules.map((rule) => rule.id))];
            return ids.flatMap((rule) => (matches.has(rule) ? [{ rule, matches: matches.get(rule)!, values: seen.get(rule)!.size }] : []));
        },
    };
};

/** A whole log at once (lines split on `\n`): the redacted log, and what was masked. */
export const redactLog = (log: string, options?: RedactOptions): { log: string; summary: RuleCount[] } => {
    const redactor = createRedactor(options);
    return { log: log.split('\n').map(redactor.line).join('\n'), summary: redactor.summary() };
};
