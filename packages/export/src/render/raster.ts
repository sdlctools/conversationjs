/*
  A coverage rasterizer in plain TypeScript (signed-area accumulation, as in font-rs): outlines → how much of each
  pixel they cover, anti-aliased, non-zero fill. The same numbers on every platform.
*/

export type Point = readonly [number, number];
export type Contour = Point[];

/** Coverage (0–1) of `contours` over a w × h grid of pixels. */
export const rasterize = (contours: readonly Contour[], w: number, h: number): Float32Array => {
    const a = new Float32Array(w * h + 2);
    const line = (x0: number, y0: number, x1: number, y1: number) => {
        if (y0 === y1) return;
        let dir = 1;
        if (y0 > y1) {
            [x0, y0, x1, y1] = [x1, y1, x0, y0];
            dir = -1;
        }
        const dxdy = (x1 - x0) / (y1 - y0);
        let x = x0;
        if (y0 < 0) x -= y0 * dxdy;
        const yEnd = Math.min(h, Math.ceil(y1));
        for (let y = Math.max(0, Math.floor(y0)); y < yEnd; y += 1) {
            const ls = y * w;
            const dy = Math.min(y + 1, y1) - Math.max(y, y0);
            const xnext = x + dxdy * dy;
            const d = dy * dir;
            // Clamped to the grid's edges, the right edge included: a shape that reaches it keeps its last column (its
            // closing contribution lands on the next row's first slot, which the running sum below expects).
            const xa = Math.max(0, Math.min(w, Math.min(x, xnext)));
            const xb = Math.max(0, Math.min(w, Math.max(x, xnext)));
            const x0f = Math.floor(xa);
            const x1c = Math.ceil(xb);
            if (x1c <= x0f + 1) {
                const xm = 0.5 * (xa + xb) - x0f;
                a[ls + x0f]! += d - d * xm;
                a[ls + x0f + 1]! += d * xm;
            } else {
                const s = 1 / (xb - xa);
                const xf0 = xa - x0f;
                const a0 = 0.5 * s * (1 - xf0) * (1 - xf0);
                const xf1 = xb - x1c + 1;
                const am = 0.5 * s * xf1 * xf1;
                a[ls + x0f]! += d * a0;
                if (x1c === x0f + 2) a[ls + x0f + 1]! += d * (1 - a0 - am);
                else {
                    const a1 = s * (1.5 - xf0);
                    a[ls + x0f + 1]! += d * (a1 - a0);
                    for (let xi = x0f + 2; xi < x1c - 1; xi += 1) a[ls + xi]! += d * s;
                    const a2 = a1 + (x1c - x0f - 3) * s;
                    a[ls + x1c - 1]! += d * (1 - a2 - am);
                }
                a[ls + x1c]! += d * am;
            }
            x = xnext;
        }
    };
    for (const pts of contours)
        for (let i = 0; i < pts.length; i += 1) {
            const p = pts[i]!;
            const q = pts[(i + 1) % pts.length]!;
            line(p[0], p[1], q[0], q[1]);
        }
    // One running sum over the whole buffer: a closed outline's contributions cancel by the end of each row.
    const cov = new Float32Array(w * h);
    let acc = 0;
    for (let i = 0; i < w * h; i += 1) {
        acc += a[i]!;
        cov[i] = Math.min(1, Math.abs(acc));
    }
    return cov;
};

/** Path commands (M, L, Q, C, Z) → flattened contours, each point mapped by `map`. */
export const flatten = (
    commands: Iterable<{ type: string; x?: number; y?: number; x1?: number; y1?: number; x2?: number; y2?: number }>,
    map: (x: number, y: number) => Point = (x, y) => [x, y],
): Contour[] => {
    const out: Contour[] = [];
    let cur: Contour = [];
    let px = 0;
    let py = 0;
    const N = 8;
    for (const c of commands) {
        if (c.type === 'Z') {
            if (cur.length) out.push(cur);
            cur = [];
            continue;
        }
        const x = c.x ?? 0;
        const y = c.y ?? 0;
        if (c.type === 'M') {
            if (cur.length) out.push(cur);
            cur = [map(x, y)];
        } else if (c.type === 'L') cur.push(map(x, y));
        else if (c.type === 'Q') {
            for (let i = 1; i <= N; i += 1) {
                const t = i / N;
                const u = 1 - t;
                cur.push(map(u * u * px + 2 * u * t * c.x1! + t * t * x, u * u * py + 2 * u * t * c.y1! + t * t * y));
            }
        } else if (c.type === 'C') {
            for (let i = 1; i <= N; i += 1) {
                const t = i / N;
                const u = 1 - t;
                cur.push(
                    map(
                        u ** 3 * px + 3 * u * u * t * c.x1! + 3 * u * t * t * c.x2! + t ** 3 * x,
                        u ** 3 * py + 3 * u * u * t * c.y1! + 3 * u * t * t * c.y2! + t ** 3 * y,
                    ),
                );
            }
        }
        px = x;
        py = y;
    }
    if (cur.length) out.push(cur);
    return out;
};

/** An SVG path's commands (absolute M, L, Q, C, Z, as HarfBuzz writes them). */
export const svgCommands = function* (d: string) {
    const re = /([MLQCZ])([^MLQCZ]*)/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(d))) {
        const n = m[2]!.trim()
            ? m[2]!
                  .trim()
                  .split(/[\s,]+/)
                  .map(Number)
            : [];
        if (m[1] === 'M' || m[1] === 'L') yield { type: m[1], x: n[0], y: n[1] };
        else if (m[1] === 'Q') yield { type: 'Q', x1: n[0], y1: n[1], x: n[2], y: n[3] };
        else if (m[1] === 'C') yield { type: 'C', x1: n[0], y1: n[1], x2: n[2], y2: n[3], x: n[4], y: n[5] };
        else yield { type: 'Z' };
    }
};

export const rect = (x: number, y: number, w: number, h: number): Contour => [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
];

export const roundRect = (x: number, y: number, w: number, h: number, r: number, reverse = false): Contour => {
    const pts: Point[] = [];
    const arc = (cx: number, cy: number, a0: number) => {
        for (let i = 0; i <= 6; i += 1) {
            const a = a0 + (i / 6) * (Math.PI / 2);
            pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
        }
    };
    arc(x + w - r, y + r, -Math.PI / 2);
    arc(x + w - r, y + h - r, 0);
    arc(x + r, y + h - r, Math.PI / 2);
    arc(x + r, y + r, Math.PI);
    return reverse ? pts.reverse() : pts;
};

export const circle = (cx: number, cy: number, r: number): Contour =>
    Array.from({ length: 32 }, (_, i) => [cx + r * Math.cos((i / 32) * 2 * Math.PI), cy + r * Math.sin((i / 32) * 2 * Math.PI)] as Point);
