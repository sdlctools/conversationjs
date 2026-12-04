/**
 * **One diagram at a time.** `mermaid.initialize` sets a single, global
 * configuration — its theme among it — so two diagrams drawn at once (one
 * light, one dark: the gallery's preview beside the app) would race and one
 * would come out in the other's colours. Every draw waits here for the one
 * before it, then initializes with its own scheme and renders.
 *
 * `mermaid` is imported here, dynamically, on the first draw: it is its own
 * chunks in a build, never the app's entry.
 */
let queue: Promise<unknown> = Promise.resolve();

export type MermaidDraw = {
    /** The id mermaid gives the SVG (and its scratch element): unique on the page. */
    id: string;
    source: string;
    dark: boolean;
    /** The page's font, for the diagram's words. Absent, mermaid's own. */
    fontFamily?: string;
};

/** Draws `source` to an SVG string, after any draw before it; rejects with mermaid's error when it does not parse. */
export const drawMermaid = ({ id, source, dark, fontFamily }: MermaidDraw): Promise<string> => {
    const run = queue.then(async () => {
        const { default: mermaid } = await import('mermaid');
        mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            htmlLabels: false,
            suppressErrorRendering: true,
            theme: dark ? 'dark' : 'default',
            ...(fontFamily !== undefined && { fontFamily }),
        });
        await mermaid.parse(source);
        const { svg } = await mermaid.render(id, source);
        return svg;
    });
    // The next draw waits for this one whether it drew or failed.
    queue = run.catch(() => undefined);
    return run;
};
