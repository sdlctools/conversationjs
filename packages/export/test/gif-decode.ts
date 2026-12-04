/*
  A minimal GIF decoder for the tests, independent of the encoder: the global palette, each frame's delay, disposal
  and rectangle, LZW decoding, and frames composited as a viewer shows them.
*/
export interface Decoded {
    width: number;
    height: number;
    palette: number[][];
    loop: number | undefined;
    frames: { x: number; y: number; w: number; h: number; delayMs: number; disposal: number; composite: Uint8Array }[];
}

const lzwDecode = (minCodeSize: number, data: Uint8Array, pixels: number): Uint8Array => {
    const out = new Uint8Array(pixels);
    const clear = 1 << minCodeSize;
    const eoi = clear + 1;
    let codeSize = minCodeSize + 1;
    let dict: number[][] = [];
    const reset = () => {
        dict = Array.from({ length: clear + 2 }, (_, i) => (i < clear ? [i] : []));
        codeSize = minCodeSize + 1;
    };
    reset();
    let bits = 0;
    let acc = 0;
    let pos = 0;
    let n = 0;
    let prev: number[] | undefined;
    while (pos < data.length || bits >= codeSize) {
        while (bits < codeSize && pos < data.length) {
            acc |= data[pos++]! << bits;
            bits += 8;
        }
        if (bits < codeSize) break;
        const code = acc & ((1 << codeSize) - 1);
        acc >>>= codeSize;
        bits -= codeSize;
        if (code === clear) {
            reset();
            prev = undefined;
            continue;
        }
        if (code === eoi) break;
        let entry: number[];
        if (code < dict.length) entry = dict[code]!;
        else if (prev) entry = [...prev, prev[0]!];
        else throw new Error('bad LZW code');
        for (const v of entry) out[n++] = v;
        if (prev && dict.length < 4096) dict.push([...prev, entry[0]!]);
        prev = entry;
        if (dict.length === 1 << codeSize && codeSize < 12) codeSize += 1;
    }
    if (n !== pixels) throw new Error(`LZW: ${n} pixels, expected ${pixels}`);
    return out;
};

export const decodeGif = (b: Uint8Array): Decoded => {
    const sig = String.fromCharCode(...b.subarray(0, 6));
    if (sig !== 'GIF89a') throw new Error(`not a GIF89a: ${sig}`);
    const u16 = (i: number) => b[i]! | (b[i + 1]! << 8);
    const width = u16(6);
    const height = u16(8);
    const packed = b[10]!;
    if (!(packed & 0x80)) throw new Error('no global palette');
    const size = 2 << (packed & 7);
    const palette: number[][] = [];
    for (let i = 0; i < size; i += 1) palette.push([b[13 + i * 3]!, b[14 + i * 3]!, b[15 + i * 3]!]);
    let p = 13 + size * 3;
    const canvas = new Uint8Array(width * height);
    const frames: Decoded['frames'] = [];
    let loop: number | undefined;
    let delayMs = 0;
    let disposal = 0;
    const subBlocks = () => {
        const parts: number[] = [];
        for (let len = b[p++]!; len; len = b[p++]!) {
            for (let i = 0; i < len; i += 1) parts.push(b[p + i]!);
            p += len;
        }
        return Uint8Array.from(parts);
    };
    for (;;) {
        const block = b[p++];
        if (block === 0x3b) break;
        if (block === 0x21) {
            const label = b[p++];
            if (label === 0xf9) {
                p += 1; // size 4
                disposal = (b[p]! >> 2) & 7;
                delayMs = u16(p + 1) * 10;
                p += 5;
            } else if (label === 0xff) {
                p += 1;
                const id = String.fromCharCode(...b.subarray(p, p + 11));
                p += 11;
                const data = subBlocks();
                if (id === 'NETSCAPE2.0') loop = data[1]! | (data[2]! << 8);
            } else subBlocks();
        } else if (block === 0x2c) {
            const x = u16(p);
            const y = u16(p + 2);
            const w = u16(p + 4);
            const h = u16(p + 6);
            const flags = b[p + 8]!;
            p += 9;
            if (flags & 0x80) throw new Error('local palettes are not expected');
            const min = b[p++]!;
            const idx = lzwDecode(min, subBlocks(), w * h);
            for (let yy = 0; yy < h; yy += 1) canvas.set(idx.subarray(yy * w, yy * w + w), (y + yy) * width + x);
            frames.push({ x, y, w, h, delayMs, disposal, composite: canvas.slice() });
        } else throw new Error(`unknown block 0x${block?.toString(16)} at ${p - 1}`);
    }
    return { width, height, palette, loop, frames };
};
