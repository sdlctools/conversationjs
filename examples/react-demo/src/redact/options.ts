import { DROPS, SECRET_RULES, type Drop, type WorkerRedactOptions } from '@conversationjs/redact';

/*
  The Redact page's choices (docs/design/redaction-page.md), as the library's options and as the command that repeats
  them. One shape, so the page and its command can't say different things.
*/

export interface RedactChoices {
    viewableOnly: boolean;
    drop: ReadonlySet<Drop>;
    emails: boolean;
    home: boolean;
    /** Built-in rules unticked. */
    rulesOff: ReadonlySet<string>;
    /** Values unticked in the findings: never masked. */
    keep: ReadonlySet<string>;
    /** One pattern per line, as typed. */
    masks: string;
}

/** For publishing: everything a reader doesn't need out, emails and home folders masked. */
export const DEFAULT_CHOICES: RedactChoices = {
    viewableOnly: true,
    drop: new Set<Drop>(['thinking']),
    emails: true,
    home: true,
    rulesOff: new Set(),
    keep: new Set(),
    masks: '',
};

export const patternsOf = (masks: string): string[] =>
    masks
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);

export const toOptions = (choices: RedactChoices): WorkerRedactOptions => ({
    viewableOnly: choices.viewableOnly,
    drop: DROPS.filter((drop) => choices.drop.has(drop)),
    emails: choices.emails,
    home: choices.home,
    ...(choices.rulesOff.size ? { rules: SECRET_RULES.map((rule) => rule.id).filter((id) => !choices.rulesOff.has(id)) } : {}),
    keep: [...choices.keep],
    masks: patternsOf(choices.masks),
    findings: true,
});

/** A shell word: as it is when it can be, else in single quotes. */
const quote = (word: string) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replace(/'/g, `'\\''`)}'`);

/** The command that does what the page did, on the file `name`. */
export const commandFor = (choices: RedactChoices, name: string): string => {
    const out = name.replace(/\.jsonl?$/i, '') + '.redacted.jsonl';
    const words = ['npx', '--yes', '-p', '@conversationjs/redact@0.1', 'conversationjs-redact', name, '-o', out];
    if (choices.viewableOnly) words.push('--viewable-only');
    const drops = DROPS.filter((drop) => choices.drop.has(drop));
    if (drops.length) words.push('--drop', drops.join(','));
    if (choices.emails) words.push('--emails');
    if (choices.home) words.push('--home');
    if (choices.rulesOff.size) words.push('--skip', [...choices.rulesOff].join(','));
    for (const value of choices.keep) words.push('--keep', value);
    for (const pattern of patternsOf(choices.masks)) words.push('--mask', pattern);
    return words.map(quote).join(' ');
};
