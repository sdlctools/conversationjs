/*
  @conversationjs/core/code-layout — for the code generators (@conversationjs/react/code, @conversationjs/element/code).

  A small layout printer, after Wadler's "prettier printer" and Prettier's own: code is described as groups that
  print on one line when they fit and break their lines when they don't. The generator builds its code with it the
  way Prettier lays the same code out (default options: 80 columns, 2 spaces), so code pasted into a project that
  runs Prettier stays as it is. A test holds the generated code to Prettier's output.
*/

export type Doc = string | readonly Doc[] | Group | Indent | Line | IfBreak;

interface Group {
    readonly kind: 'group';
    readonly contents: Doc;
    /** Break even when it fits. */
    readonly broken: boolean;
    /** Prettier's conditional group: layouts tried in order when the whole doesn't fit on one line. */
    readonly states?: readonly Doc[];
}
interface Indent {
    readonly kind: 'indent';
    readonly contents: Doc;
}
interface Line {
    readonly kind: 'line';
    /** Nothing when flat (a space otherwise). */
    readonly soft: boolean;
    /** Always a new line; the groups around it break. */
    readonly hard: boolean;
}
interface IfBreak {
    readonly kind: 'if-break';
    readonly broken: Doc;
    readonly flat: Doc;
}

export const line: Line = { kind: 'line', soft: false, hard: false };
export const softline: Line = { kind: 'line', soft: true, hard: false };
export const hardline: Line = { kind: 'line', soft: false, hard: true };
export const indent = (contents: Doc): Indent => ({ kind: 'indent', contents });
export const ifBreak = (broken: Doc, flat: Doc = ''): IfBreak => ({ kind: 'if-break', broken, flat });
export const group = (contents: Doc, broken = false): Group => ({ kind: 'group', contents, broken: broken || hasHardline(contents) });
/** Tries `states` in order (the first is the flat layout); the last is the fallback, fully broken. */
export const conditionalGroup = (states: readonly Doc[]): Group => ({
    kind: 'group',
    contents: states[0] ?? '',
    broken: false,
    states,
});
export const join = (separator: Doc, docs: readonly Doc[]): Doc[] => docs.flatMap((doc, i) => (i === 0 ? [doc] : [separator, doc]));

function hasHardline(doc: Doc): boolean {
    if (typeof doc === 'string') return false;
    if (Array.isArray(doc)) return (doc as readonly Doc[]).some(hasHardline);
    const node = doc as Group | Indent | Line | IfBreak;
    switch (node.kind) {
        case 'line':
            return node.hard;
        case 'group':
            return node.broken;
        case 'indent':
            return hasHardline(node.contents);
        case 'if-break':
            return hasHardline(node.broken);
    }
}

/** East Asian wide and fullwidth characters: two columns. */
const WIDE =
    /[\u1100-\u115f\u231a\u231b\u2329\u232a\u2e80-\u303e\u3041-\u33ff\u3400-\u4dbf\u4e00-\u9fff\ua000-\ua4cf\ua960-\ua97f\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe19\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6\u{16fe0}-\u{18cff}\u{1b000}-\u{1b2ff}\u{1f200}-\u{1f2ff}\u{20000}-\u{3fffd}]/u;
const EMOJI = /\p{Emoji_Presentation}|\p{Extended_Pictographic}\ufe0f/u;
const ZERO = /[\p{Mn}\p{Me}\p{Cc}]/u;

/** Columns a string takes, as Prettier counts them: wide characters and emoji two, combining marks none. */
export function stringWidth(text: string): number {
    if (/^[\x20-\x7e]*$/.test(text)) return text.length;
    let columns = 0;
    for (const { segment } of new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text)) {
        if (EMOJI.test(segment)) {
            columns += 2;
            continue;
        }
        for (const char of segment) columns += ZERO.test(char) ? 0 : WIDE.test(char) ? 2 : 1;
    }
    return columns;
}

type Mode = 'flat' | 'break';
type Command = readonly [indentation: number, mode: Mode, doc: Doc];

/** Whether `next` fits in `width` columns, reading on into `rest` up to its first line break. */
function fits(next: Command, rest: readonly Command[], width: number): boolean {
    const commands: Command[] = [next];
    let restIndex = rest.length;
    while (width >= 0) {
        const command = commands.pop() ?? (restIndex > 0 ? rest[--restIndex] : undefined);
        if (!command) return true;
        const [level, mode, doc] = command;
        if (typeof doc === 'string') {
            width -= stringWidth(doc);
            continue;
        }
        if (Array.isArray(doc)) {
            for (let i = doc.length - 1; i >= 0; i--) commands.push([level, mode, (doc as readonly Doc[])[i]!]);
            continue;
        }
        const node = doc as Group | Indent | Line | IfBreak;
        switch (node.kind) {
            case 'indent':
                commands.push([level + 1, mode, node.contents]);
                break;
            case 'group': {
                const groupMode = node.broken ? 'break' : mode;
                commands.push([level, groupMode, node.states && groupMode === 'break' ? node.states.at(-1)! : node.contents]);
                break;
            }
            case 'if-break':
                commands.push([level, mode, mode === 'break' ? node.broken : node.flat]);
                break;
            case 'line':
                if (mode === 'break' || node.hard) return true;
                if (!node.soft) width -= 1;
                break;
        }
    }
    return false;
}

/** Lays `doc` out in `width` columns, indenting by `tab`. */
export function print(doc: Doc, width = 80, tab = '  '): string {
    let out = '';
    let column = 0;
    const commands: Command[] = [[0, 'break', doc]];
    while (commands.length) {
        const [level, mode, current] = commands.pop()!;
        if (typeof current === 'string') {
            out += current;
            column += stringWidth(current);
            continue;
        }
        if (Array.isArray(current)) {
            for (let i = current.length - 1; i >= 0; i--) commands.push([level, mode, (current as readonly Doc[])[i]!]);
            continue;
        }
        const node = current as Group | Indent | Line | IfBreak;
        switch (node.kind) {
            case 'indent':
                commands.push([level + 1, mode, node.contents]);
                break;
            case 'if-break':
                commands.push([level, mode, mode === 'break' ? node.broken : node.flat]);
                break;
            case 'line':
                if (mode === 'flat' && !node.hard) {
                    if (!node.soft) {
                        out += ' ';
                        column += 1;
                    }
                } else {
                    out = out.replace(/[ \t]+$/, '') + '\n' + tab.repeat(level);
                    column = tab.length * level;
                }
                break;
            case 'group': {
                if (mode === 'flat' && !node.broken) {
                    commands.push([level, 'flat', node.contents]);
                    break;
                }
                const flat: Command = [level, 'flat', node.contents];
                if (!node.broken && fits(flat, commands, width - column)) {
                    commands.push(flat);
                } else if (node.states) {
                    const fallback: Command = [level, 'break', node.states.at(-1)!];
                    const chosen = node.broken
                        ? fallback
                        : (node.states
                              .slice(1, -1)
                              .map((state): Command => [level, 'flat', state])
                              .find((state) => fits(state, commands, width - column)) ?? fallback);
                    commands.push(chosen);
                } else {
                    commands.push([level, 'break', node.contents]);
                }
                break;
            }
        }
    }
    return out;
}

// --- JavaScript and JSX, as Prettier writes them (both generators' React code) ----------------------------------

const ESCAPES: Record<string, string> = { '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t', '\u2028': '\\u2028', '\u2029': '\\u2029' };

/** A JavaScript string literal, quoted as Prettier quotes it: double quotes unless the text has more of them than single ones. */
export const jsString = (text: string): string => {
    const doubles = (text.match(/"/g) ?? []).length;
    const singles = (text.match(/'/g) ?? []).length;
    const quote = doubles > singles ? "'" : '"';
    const body = text.replace(/[\\\n\r\t\u2028\u2029"']|[\u0000-\u001f]/g, (char) => {
        if (char === quote) return `\\${char}`;
        if (char === '"' || char === "'") return char;
        return ESCAPES[char] ?? `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`;
    });
    return `${quote}${body}${quote}`;
};

/**
 * Text for a one-line comment in any generated file, `// …` in a script or `<!-- … -->` in markup, so that it stays
 * one: a line break (which ends a `//` comment) is written as its escape, `-->` and `--!>` (which end a markup comment)
 * and `</script` (which ends the script around a comment) are broken apart. Other text is unchanged.
 */
export const commentText = (text: string): string =>
    text
        .replace(/[\r\n\u2028\u2029]/g, (char) => ESCAPES[char]!)
        .replace(/--(!?)>/g, '--$1 >')
        .replace(/<\/(script)/gi, '<\\/$1');

/** A JSX attribute: `name`, `name="text"` or `name={value}`. */
export const jsxAttribute = (name: string, value: string | number | boolean): string => {
    if (value === true) return name;
    if (typeof value !== 'string') return `${name}={${value}}`;
    // A JSX string can't escape anything and reads `&…;` as an entity: anything a string can't hold goes in braces.
    if (/[&\\\n\r\t\u2028\u2029]|[\u0000-\u001f]/.test(value) || (value.includes('"') && value.includes("'"))) return `${name}={${jsString(value)}}`;
    return value.includes('"') ? `${name}='${value}'` : `${name}="${value}"`;
};

export interface JsxElement {
    name: string;
    attributes: readonly string[];
    children?: readonly (JsxElement | string)[];
}

/**
 * A JSX element. With children, it breaks when it holds elements or has more than one attribute (as Prettier does).
 * A tag whose only attribute is a one-line string stays on one line, however long (Prettier's rule too).
 */
export const jsx = (element: JsxElement): Doc => {
    const attributes = element.attributes.map((attribute) => [line, attribute]);
    const only = element.attributes.length === 1 && /^[\w-]+=(?:"[^"\n]*"|'[^'\n]*')$/.test(element.attributes[0]!) ? element.attributes[0] : undefined;
    if (!element.children?.length) return only ? ['<', element.name, ' ', only, ' />'] : group(['<', element.name, indent(attributes), line, '/>']);
    const open = only ? ['<', element.name, ' ', only, '>'] : group(['<', element.name, indent(attributes), softline, '>']);
    const children = element.children.map((child) => (typeof child === 'string' ? child : jsx(child)));
    const forced = element.attributes.length > 1 || element.children.some((child) => typeof child !== 'string');
    return group([open, indent([forced ? hardline : softline, join(hardline, children)]), forced ? hardline : softline, '</', element.name, '>']);
};

/** `return <… />;`, the element in parentheses when it takes more than a line. */
export const returnJsx = (element: Doc): Doc => ['return ', group([ifBreak('('), indent([softline, element]), softline, ifBreak(')')]), ';'];

export const functionComponent = (name: string, body: readonly Doc[]): Doc => [
    `export default function ${name}() {`,
    indent([hardline, join(hardline, body)]),
    hardline,
    '}',
];
