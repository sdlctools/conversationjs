import { createPlayer, type Player, type PlayerOptions } from '@conversationjs/core';
import { frameOps, type Layout } from './layout';
import { concat, createIndexer, gifFrame, gifHeader, GIF_TRAILER, quantizePalette, type Rect } from './gif';
import type { Rgb } from './render/palette';

/*
  From a log to GIF frames. The player's clock is virtual, so it is advanced 1/fps at a time; consecutive samples
  showing the same frame (`frame.key`) become one GIF frame with a longer delay. Only the rectangle that changed since
  the previous frame is encoded.

  A long export is cut into segments where the frame changes; each is encoded on its own (in parallel workers, by
  the browser and command-line versions) and the parts are joined: the same bytes as one pass.
*/

export interface PlaybackOptions {
    /** The last N turns animated, the ones before already printed (default 30); or 'all'. */
    turns?: number | 'all';
    /** Samples per second of playback (default 10). */
    fps?: number;
    /** The player's own options: speed, the working verbs, thinking shown, timings. */
    player?: Pick<PlayerOptions, 'speed' | 'verbs' | 'doneVerbs' | 'showThinking' | 'timing'>;
}

export interface Playback {
    player: Player;
    /** Turns in the log (a turn starts with a prompt or a slash command). */
    turns: number;
    /** Turns animated: all, or the last N. */
    animated: number;
    /** ms of playback between samples. */
    step: number;
}

/** A player over the whole log, the last N turns animated and the ones before already printed. */
export const openPlayback = (log: string, options: PlaybackOptions = {}): Playback => {
    const step = 1000 / (options.fps ?? 10);
    const probe = createPlayer({ loop: false });
    probe.write(log);
    probe.end();
    const starts = probe.events.filter((e) => e.type === 'prompt' || e.type === 'command');
    const want = options.turns ?? 30;
    if (want === 'all' || starts.length <= want) {
        // The player's `history: N` would print everything at once when there are N turns or fewer: animate all.
        const player = createPlayer({ ...options.player, loop: false });
        player.write(log);
        player.end();
        return { player, turns: starts.length, animated: starts.length, step };
    }
    // The player counts prompts for `history: N`; a turn can also start with a command, so count the prompts among
    // the last N turn starts.
    const prompts = starts.slice(-want).filter((e) => e.type === 'prompt').length;
    const player = createPlayer({ ...options.player, loop: false, history: Math.max(1, prompts) });
    player.write(log, { history: true });
    player.historyEnd();
    player.end();
    return { player, turns: starts.length, animated: want, step };
};

/** Every sample's frame key, by walking the clock without drawing (cheap: 0.15 s for a 22-minute session). */
export const frameKeys = (playback: Playback): string[] => {
    const { player, step } = playback;
    const keys: string[] = [];
    for (;;) {
        keys.push(player.frame().key);
        if (player.position >= player.duration) return keys;
        player.advance(step);
    }
};

/** Cut the samples into segments of about `perSegment` distinct frames, each starting where the frame changes. */
export const planSegments = (keys: readonly string[], perSegment = 700): [number, number][] => {
    const segs: [number, number][] = [];
    let start = 0;
    let distinct = 0;
    for (let i = 1; i <= keys.length; i += 1) {
        if (i === keys.length) {
            segs.push([start, i]);
            break;
        }
        if (keys[i] !== keys[i - 1] && ++distinct >= perSegment) {
            segs.push([start, i]);
            start = i;
            distinct = 0;
        }
    }
    return segs;
};

/** What encoding needs of a renderer (the atlas and canvas renderers both fit). */
export interface FrameRenderer {
    kind: 'indexed' | 'rgba';
    width: number;
    height: number;
    draw(ops: ReturnType<typeof frameOps>): Uint8Array | Uint8ClampedArray;
}

export interface SegmentResult {
    /** The segment's GIF frames, ready to join. */
    bytes: Uint8Array;
    frames: number;
    drawMs: number;
    encodeMs: number;
}

/**
 * Render and encode samples [from, to) of a fresh playback. `palette`: the GIF's palette (for an RGBA renderer, the
 * colours its pixels are matched to; an indexed renderer's indices already point into it).
 */
export const encodeSegment = (
    log: string,
    options: PlaybackOptions,
    layout: Layout,
    renderer: FrameRenderer,
    palette: readonly Rgb[],
    [from, to]: readonly [number, number],
): SegmentResult => {
    const { player, step } = openPlayback(log, options);
    const { width: W, height: H } = renderer;
    const indexer = renderer.kind === 'indexed' ? undefined : createIndexer(palette);
    const toIndices = (px: Uint8Array | Uint8ClampedArray): Uint8Array => (indexer ? indexer(px as Uint8ClampedArray) : (px as Uint8Array));
    const t = { draw: 0, encode: 0 };
    const render = (frame: ReturnType<Player['frame']>) => {
        const t0 = performance.now();
        const px = toIndices(renderer.draw(frameOps(frame, layout)));
        t.draw += performance.now() - t0;
        return px;
    };
    const changed = (a: Uint8Array, b: Uint8Array): Rect | undefined => {
        let x0 = W;
        let y0 = H;
        let x1 = -1;
        let y1 = -1;
        for (let y = 0; y < H; y += 1) {
            const row = y * W;
            for (let x = 0; x < W; x += 1) {
                if (a[row + x] !== b[row + x]) {
                    if (x < x0) x0 = x;
                    if (x > x1) x1 = x;
                    if (y < y0) y0 = y;
                    y1 = y;
                }
            }
        }
        return x1 < 0 ? undefined : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
    };
    const crop = (px: Uint8Array, r: Rect) => {
        const out = new Uint8Array(r.w * r.h);
        for (let y = 0; y < r.h; y += 1) out.set(px.subarray((r.y + y) * W + r.x, (r.y + y) * W + r.x + r.w), y * r.w);
        return out;
    };

    // The frame before the segment is its baseline.
    let prev: Uint8Array | undefined;
    for (let i = 0; i < from; i += 1) {
        if (i === from - 1) prev = render(player.frame());
        player.advance(step);
    }
    const parts: Uint8Array[] = [];
    let held: { rect: Rect; pixels: Uint8Array; ms: number } | undefined;
    const flush = () => {
        if (!held) return;
        const t0 = performance.now();
        // Browsers stretch delays under 20 ms; GIF delays are in hundredths of a second.
        parts.push(gifFrame(crop(held.pixels, held.rect), held.rect, Math.max(20, Math.round(held.ms / 10) * 10)));
        t.encode += performance.now() - t0;
    };
    let lastKey: string | undefined;
    for (let i = from; i < to; i += 1) {
        const frame = player.frame();
        if (frame.key === lastKey && held) held.ms += step;
        else {
            lastKey = frame.key;
            const px = render(frame);
            const t0 = performance.now();
            let rect = prev ? changed(prev, px) : { x: 0, y: 0, w: W, h: H };
            t.encode += performance.now() - t0;
            if (!rect && held) held.ms += step;
            else {
                // The same pixels at a segment's start still need a frame to carry the time: one pixel.
                rect ??= { x: 0, y: 0, w: 1, h: 1 };
                flush();
                held = { rect, pixels: px, ms: step };
                prev = px;
            }
        }
        player.advance(step);
    }
    flush();
    return { bytes: concat(parts), frames: parts.length, drawMs: t.draw, encodeMs: t.encode };
};

/** A GIF from its parts: header, palette and loop, then the segments' frames in order, then the trailer. */
export const assembleGif = (width: number, height: number, palette: readonly Rgb[], parts: readonly Uint8Array[]): Uint8Array =>
    concat([gifHeader(width, height, palette), ...parts, GIF_TRAILER]);

/** For an RGBA renderer: one palette for the whole GIF, from 24 frames spread over the playback. */
export const samplePalette = (log: string, options: PlaybackOptions, layout: Layout, renderer: FrameRenderer, samples = 24): Rgb[] => {
    const { player } = openPlayback(log, options);
    const frames: Uint8ClampedArray[] = [];
    for (let i = 0; i < samples; i += 1) {
        player.seek((player.duration * i) / samples);
        frames.push(renderer.draw(frameOps(player.frame(), layout)) as Uint8ClampedArray);
    }
    return quantizePalette(frames);
};

/** The whole GIF in one pass (no workers): for tests, small exports, and as the reference for parallel ones. */
export const encodeGif = (log: string, options: PlaybackOptions, layout: Layout, renderer: FrameRenderer, palette: readonly Rgb[]): Uint8Array => {
    const keys = frameKeys(openPlayback(log, options));
    const { bytes } = encodeSegment(log, options, layout, renderer, palette, [0, keys.length]);
    return assembleGif(renderer.width, renderer.height, palette, [bytes]);
};
