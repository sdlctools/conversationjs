/* A few lines of DOM building, so the renderer reads like the markup it makes. */

export type Child = Node | string | null | undefined | false | readonly Child[];

/** Attributes: `undefined` and `false` are left out, `true` is written as "true" (as React writes aria-hidden). */
export type Attributes = Record<string, string | number | boolean | undefined>;

export const append = (parent: Node, children: readonly Child[]): void => {
    const doc = parent.ownerDocument ?? (parent as Document);
    for (const child of children) {
        if (child === null || child === undefined || child === false || child === '') continue;
        if (Array.isArray(child)) append(parent, child);
        else if (typeof child === 'string') parent.appendChild(doc.createTextNode(child));
        else parent.appendChild(child as Node);
    }
};

export const h = (doc: Document, tag: string, attributes: Attributes | null, ...children: Child[]): HTMLElement => {
    const element = doc.createElement(tag);
    for (const [name, value] of Object.entries(attributes ?? {})) {
        if (value === undefined || value === false) continue;
        element.setAttribute(name, value === true ? 'true' : String(value));
    }
    append(element, children);
    return element;
};

export const cx = (...names: (string | false | undefined)[]): string => names.filter(Boolean).join(' ');
