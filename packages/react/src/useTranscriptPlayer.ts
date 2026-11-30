import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
    fromText,
    Player,
    PLAYER_DEFAULTS,
    type ConversationStats,
    type Frame,
    type PlayerOptions,
    type SessionMeta,
    type StatsPoint,
    type TranscriptSource,
    type Skipped,
} from '@conversationjs/core';
import { TRANSCRIPT_PLAYER_HOOK_DEFAULTS } from './defaults';

/*
  The hook: a `Player` driven by requestAnimationFrame, re-rendering only
  when what is on screen changes (`frame.key`).

  `source` is a `TranscriptSource` (`fromUrl`, `fromFile`, `fromFileHandle`,
  `fromEventSource`…) or a log's text. A new source — by identity, so keep
  it in `useMemo` — starts a new player; so do changes to the options that
  shape the timeline (history, thinking, timing, limits, tools, loop).
  Speed changes apply in place.
*/

export type SourceInput = TranscriptSource | string | null | undefined;

export interface UseTranscriptPlayerOptions extends PlayerOptions {
    /** Start playing as soon as there is something to play (default true). */
    autoPlay?: boolean;
    /**
     * Under `prefers-reduced-motion`, start paused and show everything read so
     * far, settled (default `'respect'`).
     */
    reducedMotion?: 'respect' | 'ignore';
    /**
     * Start from this point of the replay, in ms of playback (`position`'s unit), once the log has that much
     * (default 0). Restarting, and looping, go back to the beginning.
     */
    startAt?: number;
}

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'waiting' | 'ended' | 'error';

export interface TranscriptPlayerControls {
    frame: Frame;
    /** The underlying player (null until a source is given). */
    player: Player | null;
    status: PlaybackStatus;
    error: unknown;
    meta: SessionMeta;
    playing: boolean;
    play(): void;
    pause(): void;
    toggle(): void;
    restart(): void;
    /** Jump to `ms` of playback; for a finished log, `duration` is its end. */
    seek(ms: number): void;
    /** Show everything read so far, settled. */
    skipToEnd(): void;
    position: number;
    duration: number;
    speed: number;
    setSpeed(speed: number): void;
    /** The source follows a live log. */
    live: boolean;
    /**
     * With the `stats` option: the figures as of the moment on screen (`now`:
     * context, tokens, cost so far) and for everything read (`total`).
     */
    stats: { now: StatsPoint; total: ConversationStats } | undefined;
    /** The source's history started part-way through the log (`from: { turns: -N }`): what isn't shown. */
    skipped: Skipped | undefined;
}

export const EMPTY_FRAME: Frame = {
    committed: [],
    committedCount: 0,
    transient: [],
    status: { kind: 'idle' },
    input: '',
    cursor: true,
    blinkOn: true,
    key: 'empty',
};

/** `prefers-reduced-motion: reduce`, live. */
export const usePrefersReducedMotion = (): boolean => {
    const query = '(prefers-reduced-motion: reduce)';
    const [reduced, setReduced] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(query).matches);
    useEffect(() => {
        if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
        const list = window.matchMedia(query);
        const update = () => setReduced(list.matches);
        update();
        list.addEventListener('change', update);
        return () => list.removeEventListener('change', update);
    }, []);
    return reduced;
};

/** The longest step one animation frame may take — after a background tab wakes, playback resumes instead of jumping. */
const MAX_STEP = 100;

export const useTranscriptPlayer = (source: SourceInput, options: UseTranscriptPlayerOptions = {}): TranscriptPlayerControls => {
    const {
        autoPlay = TRANSCRIPT_PLAYER_HOOK_DEFAULTS.autoPlay,
        reducedMotion: motionPolicy = TRANSCRIPT_PLAYER_HOOK_DEFAULTS.reducedMotion,
        speed: initialSpeed = PLAYER_DEFAULTS.speed,
        startAt = TRANSCRIPT_PLAYER_HOOK_DEFAULTS.startAt,
        ...playerOptions
    } = options;
    const prefersReduced = usePrefersReducedMotion();
    const reduced = motionPolicy === 'respect' && prefersReduced;

    const resolved = useMemo<TranscriptSource | null>(() => (typeof source === 'string' ? fromText(source) : (source ?? null)), [source]);
    const [player, setPlayer] = useState<Player | null>(null);
    const [frame, setFrame] = useState<Frame>(EMPTY_FRAME);
    const [playing, setPlaying] = useState(autoPlay && !reduced);
    const [speed, setSpeedState] = useState(initialSpeed);
    const [, setRevision] = useState(0);
    const keyRef = useRef(frame.key);
    /** Until the reader presses play, a reduced-motion player shows the head of the log, settled. */
    const followHead = useRef(reduced);
    const speedRef = useRef(speed);
    speedRef.current = speed;

    const { history, showThinking, loop, maxLag, timing, limits, tools, verbs, doneVerbs, stats } = playerOptions;
    const timingKey = JSON.stringify(timing ?? null);
    const limitsKey = JSON.stringify(limits ?? null);
    const statsKey = JSON.stringify(stats ?? null);

    const show = useCallback((next: Player) => {
        const value = next.frame();
        keyRef.current = value.key;
        setFrame(value);
    }, []);

    useEffect(() => {
        if (!resolved) {
            setPlayer(null);
            setFrame(EMPTY_FRAME);
            return undefined;
        }
        const next = new Player({ history, showThinking, loop, maxLag, timing, limits, tools, verbs, doneVerbs, stats, speed: speedRef.current });
        // Where to start, until the log has reached it (or ended short of it).
        let start = startAt > 0 ? startAt : undefined;
        const unsubscribe = next.subscribe(() => {
            if (followHead.current) {
                next.seek(Math.max(0, next.duration - 1));
                show(next);
            } else if (start !== undefined && (next.duration > start || next.isEnded)) {
                next.seek(Math.min(start, Math.max(0, next.duration - 1)));
                start = undefined;
                show(next);
            }
            setRevision((value) => value + 1);
        });
        const stop = next.connect(resolved);
        setPlayer(next);
        show(next);
        return () => {
            stop();
            unsubscribe();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- timing and limits are compared by value
    }, [resolved, history, showThinking, loop, maxLag, timingKey, limitsKey, statsKey, tools, verbs, doneVerbs, startAt, show]);

    // A changed `speed` option wins over `setSpeed`.
    useEffect(() => setSpeedState(initialSpeed), [initialSpeed]);

    useEffect(() => {
        player?.setSpeed(speed);
    }, [player, speed]);

    useEffect(() => {
        if (reduced && !playing) {
            followHead.current = true;
            if (player) {
                player.seek(Math.max(0, player.duration - 1));
                show(player);
            }
        }
        // Only when the preference itself changes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [reduced]);

    useEffect(() => {
        if (!player || !playing) return undefined;
        let handle = 0;
        let last: number | undefined;
        const tick = (now: number) => {
            if (last !== undefined) player.advance(Math.min(MAX_STEP, now - last));
            last = now;
            const next = player.frame();
            if (next.key !== keyRef.current) {
                keyRef.current = next.key;
                setFrame(next);
            }
            handle = requestAnimationFrame(tick);
        };
        handle = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(handle);
    }, [player, playing]);

    const play = useCallback(() => {
        followHead.current = false;
        if (player?.isFinished && player.isEnded && !player.options.loop) player.restart();
        setPlaying(true);
    }, [player]);
    const pause = useCallback(() => setPlaying(false), []);
    const toggle = useCallback(() => (playing ? pause() : play()), [playing, pause, play]);
    const restart = useCallback(() => {
        if (!player) return;
        followHead.current = false;
        player.restart();
        show(player);
    }, [player, show]);
    const seek = useCallback(
        (ms: number) => {
            if (!player) return;
            followHead.current = false;
            player.seek(ms);
            show(player);
        },
        [player, show],
    );
    const skipToEnd = useCallback(() => {
        if (!player) return;
        player.seek(Math.max(0, player.duration - 1));
        show(player);
    }, [player, show]);

    let status: PlaybackStatus = 'idle';
    if (player) {
        if (player.error !== undefined) status = 'error';
        else if (player.events.length === 0 && !player.isEnded) status = 'loading';
        else if (player.isEnded && player.isFinished) status = 'ended';
        else if (!playing) status = 'paused';
        else if (player.isWaiting) status = 'waiting';
        else status = 'playing';
    }

    return {
        frame,
        player,
        status,
        error: player?.error,
        meta: player?.meta ?? {},
        playing,
        play,
        pause,
        toggle,
        restart,
        seek,
        skipToEnd,
        position: player?.position ?? 0,
        duration: player?.duration ?? 0,
        speed,
        setSpeed: setSpeedState,
        live: resolved?.live ?? false,
        skipped: player?.skipped,
        stats: player?.stats ? { now: player.stats.at(player.playbackTs ?? Number.NEGATIVE_INFINITY), total: player.stats.snapshot() } : undefined,
    };
};
