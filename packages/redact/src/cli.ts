import { createReadStream, createWriteStream, readFileSync, realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { createRedactor, DROPS, type Drop, type RemovedCount, type RuleCount } from './redactor';
import { EMAIL_RULE, HOME_RULE } from './rules';
import { SECRET_RULES } from './rules';

const USAGE = `Usage: conversationjs-redact <log.jsonl | -> [-o <out.jsonl>] [--mask <regex>]… [--mask-file <file>]
                             [--emails] [--home] [--viewable-only] [--drop <what>,…] [--keep <value>]…
                             [--skip <rule>,…] [--quiet]
       conversationjs-redact --rules

  Writes a copy of a Claude Code session log with its secrets masked, as [redacted: <rule> N]:
  to <out.jsonl>, or to stdout. A summary of what was masked goes to stderr.

  --mask <regex>     also mask what this pattern matches (JavaScript syntax), marked "custom"; repeatable
  --mask-file <file> one such pattern per line (blank lines and lines starting with # are skipped)
  --emails           also mask email addresses
  --home             show home folders (/home/<name>, /Users/<name>) as ~
  --viewable-only    keep only what the player and its stats read: no account ids, API requests, file
                     backups or attachments. Use it for a log you publish
  --drop <what>,…    take out thinking, images, tool-results or tool-inputs (each leaves a marker or an
                     empty block where it was)
  --keep <value>     never mask this exact value (a false alarm); repeatable
  --skip <rule>,…    don't use these built-in rules (see --rules)
  --quiet            no summary
  --rules            list the built-in rules

  Masking is best effort: read the result before you share it.`;

export interface CliIo {
    stdin: NodeJS.ReadableStream;
    stdout: NodeJS.WritableStream;
    stderr: NodeJS.WritableStream;
}

const formatRemoved = (removed: RemovedCount[]): string => {
    if (removed.length === 0) return '';
    const width = Math.max(...removed.map((row) => String(row.count).length));
    return `Took out:\n${removed.map((row) => `  ${String(row.count).padStart(width)} ${row.what}`).join('\n')}\n`;
};

const formatSummary = (summary: RuleCount[], lines: number): string => {
    if (summary.length === 0) return `Redacted ${lines} lines: nothing matched. Masking is best effort: read the result before you share it.\n`;
    const width = Math.max(...summary.map((row) => row.rule.length));
    const rows = summary.map((row) => {
        const matches = `${String(row.matches).padStart(6)} ${row.matches === 1 ? 'match,' : 'matches,'}`;
        return `  ${row.rule.padEnd(width)}  ${matches.padEnd(15)} ${row.values} ${row.values === 1 ? 'value' : 'values'}`;
    });
    return `Redacted ${lines} lines:\n${rows.join('\n')}\nMasking is best effort: read the result before you share it.\n`;
};

/** Runs the command; resolves to its exit code. */
export const run = async (args: readonly string[], io: CliIo): Promise<number> => {
    const fail = (message: string) => {
        io.stderr.write(`${message}\n\n${USAGE}\n`);
        return 2;
    };
    let input: string | undefined;
    let output: string | undefined;
    let quiet = false;
    let viewableOnly = false;
    let emails = false;
    let home = false;
    const keep: string[] = [];
    const skip: string[] = [];
    const drop: Drop[] = [];
    const masks: string[] = [];
    for (let i = 0; i < args.length; i += 1) {
        const arg = args[i]!;
        const value = () => {
            const next = args[i + 1];
            if (next === undefined) throw new Error(`${arg} needs a value`);
            i += 1;
            return next;
        };
        try {
            if (arg === '-h' || arg === '--help') {
                io.stdout.write(`${USAGE}\n`);
                return 0;
            } else if (arg === '--rules') {
                const all = [
                    ...SECRET_RULES,
                    { ...EMAIL_RULE, description: `${EMAIL_RULE.description} (--emails)` },
                    { ...HOME_RULE, description: `${HOME_RULE.description} (--home)` },
                ];
                const width = Math.max(...all.map((rule) => rule.id.length));
                io.stdout.write(`${all.map((rule) => `${rule.id.padEnd(width)}  ${rule.description}`).join('\n')}\n`);
                return 0;
            } else if (arg === '-o' || arg === '--output') output = value();
            else if (arg === '--mask') masks.push(value());
            else if (arg === '--mask-file')
                masks.push(
                    ...readFileSync(value(), 'utf8')
                        .split('\n')
                        .map((line) => line.trim())
                        .filter((line) => line && !line.startsWith('#')),
                );
            else if (arg === '--viewable-only') viewableOnly = true;
            else if (arg === '--emails') emails = true;
            else if (arg === '--home') home = true;
            else if (arg === '--keep') keep.push(value());
            else if (arg === '--skip') {
                for (const id of value()
                    .split(',')
                    .map((part) => part.trim())) {
                    if (!SECRET_RULES.some((rule) => rule.id === id)) return fail(`--skip takes built-in rules (see --rules); got ${id || 'nothing'}`);
                    skip.push(id);
                }
            } else if (arg === '--drop') {
                for (const what of value()
                    .split(',')
                    .map((part) => part.trim())) {
                    if (!DROPS.includes(what as Drop)) return fail(`--drop takes ${DROPS.join(', ')} (got ${what || 'nothing'})`);
                    drop.push(what as Drop);
                }
            } else if (arg === '--quiet') quiet = true;
            else if (arg.startsWith('-') && arg !== '-') return fail(`Unknown option ${arg}`);
            else if (input === undefined) input = arg;
            else return fail(`One log at a time (got ${input} and ${arg})`);
        } catch (error) {
            return fail(error instanceof Error ? error.message : String(error));
        }
    }
    if (input === undefined) return fail('Which log?');
    if (input !== '-') {
        try {
            if (!statSync(input).isFile()) return fail(`${input} isn't a file`);
        } catch {
            return fail(`Can't read ${input}`);
        }
    }
    if (output !== undefined && input !== '-') {
        const same = (() => {
            try {
                return realpathSync(input) === realpathSync(output);
            } catch {
                return resolve(input) === resolve(output);
            }
        })();
        if (same) return fail('The output would overwrite the log: pick another file');
    }

    let redactor;
    try {
        const rules = skip.length ? SECRET_RULES.filter((rule) => !skip.includes(rule.id)) : undefined;
        redactor = createRedactor({ masks, emails, home, viewableOnly, drop, keep, ...(rules ? { rules } : {}) });
    } catch (error) {
        return fail(`Bad --mask: ${error instanceof Error ? error.message : String(error)}`);
    }

    const source = input === '-' ? io.stdin : createReadStream(input, { encoding: 'utf8' });
    const sink = output === undefined ? io.stdout : createWriteStream(output);
    let lines = 0;
    try {
        const reading = createInterface({ input: source, crlfDelay: Infinity });
        for await (const line of reading) {
            lines += 1;
            const out = redactor.line(line);
            // A record the options dropped leaves no line.
            if (out === '' && line.trim() !== '') continue;
            if (!sink.write(`${out}\n`)) await once(sink, 'drain');
        }
        const last = redactor.end();
        if (last) sink.write(`${last}\n`);
        if (output !== undefined) {
            (sink as NodeJS.WritableStream).end();
            await once(sink, 'finish');
        }
    } catch (error) {
        io.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
        return 1;
    }
    if (!quiet) io.stderr.write(formatRemoved(redactor.removed()) + formatSummary(redactor.summary(), lines));
    return 0;
};
