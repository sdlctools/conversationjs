/** A file's text, imported with `?raw` (Vite; the build's `raw` plugin in tsdown.config.ts). */
declare module '*?raw' {
    const text: string;
    export default text;
}
