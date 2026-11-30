import { fromText, Player, PLAYER_DEFAULTS, type Frame, type PlayerOptions, type SessionMeta, type Skipped, type TranscriptSource } from '@conversationjs/core';

/*
  Playback: a core Player driven by animation frames, without a framework. It does what the React hook
  useTranscriptPlayer does (packages/react/src/useTranscriptPlayer.ts) with the same rules: autoplay, speed, startAt,
  prefers-reduced-motion, play at the end starting over. Kept framework-free so it could serve the hook too once the
  renderers merge (docs/design/web-component.md).
*/

export type PlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'waiting' | 'ended' | 'error';

export interface PlaybackOptions extends PlayerOptions {
    /** Start playing as soon as there is something to play (default true). */
    autoPlay?: boolean;
    /** Under `prefers-reduced-motion`, start paused and show everything read so far, settled (default 'respect'). */
    reducedMotion?: 'respect' | 'ignore';
    /** Start from this point of the replay, in ms of playback, once the log has that much (default 0). */
    startAt?: number;
}

/** What changed: the frame on screen, or the state around it (playing, status, position, data). */
export type PlaybackChange = 'frame' | 'state';

/** The browser APIs it uses, replaceable in tests. */
export interface PlaybackEnvironment {
    requestFrame(callback: (now: number) => void): number;
    cancelFrame(handle: number): void;
    /** `prefers-reduced-motion: reduce`, and a way to hear it change; null where it can't be asked. */
    reducedMotionQuery(): {
        matches: boolean;
        addEventListener(type: 'change', listener: () => void): void;
        removeEventListener(type: 'change', listener: () => void): void;
    } | null;
}

const browser = (): PlaybackEnvironment => ({
    requestFrame: (callback) => requestAnimationFrame(callback),
    cancelFrame: (handle) => cancelAnimationFrame(handle),
    reducedMotionQuery: () => (typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null),
});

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

/** The longest step one animation frame may take: after a background tab wakes, playback resumes instead of jumping. */
const MAX_STEP = 100;

/** The options that shape the timeline: a change starts a new player (speed applies in place). */
const TIMELINE = ['history', 'showThinking', 'loop', 'maxLag', 'timing', 'limits', 'tools', 'verbs', 'doneVerbs', 'stats', 'startAt'] as const;

export class Playback {
    private options: PlaybackOptions;
    private source: TranscriptSource | null = null;
    private current: Player | null = null;
    private stop: (() => void) | null = null;
    private shown: Frame = EMPTY_FRAME;
    private isPlaying: boolean;
    private speedValue: number;
    /** Until the reader presses play, a reduced-motion player shows the head of the log, settled. */
    private followHead: boolean;
    private handle: number | undefined;
    private last: number | undefined;
    private listeners = new Set<(change: PlaybackChange) => void>();
    private query: ReturnType<PlaybackEnvironment['reducedMotionQuery']>;
    private readonly onMotion = () => this.motionChanged();

    constructor(
        options: PlaybackOptions = {},
        private readonly env: PlaybackEnvironment = browser(),
    ) {
        this.options = { ...options };
        this.query = env.reducedMotionQuery();
        this.query?.addEventListener('change', this.onMotion);
        const reduced = this.reduced;
        this.isPlaying = (options.autoPlay ?? true) && !reduced;
        this.followHead = reduced;
        this.speedValue = options.speed ?? PLAYER_DEFAULTS.speed;
    }

    // --- the source and the options -------------------------------------------------------------------------------

    /** A source, or a log's text; null for none. A new one starts a new player. */
    setSource(source: TranscriptSource | string | null): void {
        this.source = typeof source === 'string' ? fromText(source) : source;
        this.restartPlayer();
    }

    /** New options: the timeline's (history, loop, startAt…) start a new player; speed applies in place. */
    setOptions(options: PlaybackOptions): void {
        const before = this.options;
        this.options = { ...options };
        if (options.speed !== undefined && options.speed !== before.speed) this.setSpeed(options.speed);
        const changed = TIMELINE.some((key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(options[key] ?? null));
        if ((options.reducedMotion ?? 'respect') !== (before.reducedMotion ?? 'respect')) this.motionChanged();
        if (changed) this.restartPlayer();
    }

    // --- what it shows -----------------------------------------------------------------------------------------------

    get frame(): Frame {
        return this.shown;
    }
    get player(): Player | null {
        return this.current;
    }
    get playing(): boolean {
        return this.isPlaying;
    }
    get speed(): number {
        return this.speedValue;
    }
    get position(): number {
        return this.current?.position ?? 0;
    }
    get duration(): number {
        return this.current?.duration ?? 0;
    }
    get meta(): SessionMeta {
        return this.current?.meta ?? {};
    }
    get error(): unknown {
        return this.current?.error;
    }
    get skipped(): Skipped | undefined {
        return this.current?.skipped;
    }
    /** The source follows a live log. */
    get live(): boolean {
        return this.source?.live ?? false;
    }
    get status(): PlaybackStatus {
        const player = this.current;
        if (!player) return 'idle';
        if (player.error !== undefined) return 'error';
        if (player.events.length === 0 && !player.isEnded) return 'loading';
        if (player.isEnded && player.isFinished) return 'ended';
        if (!this.isPlaying) return 'paused';
        if (player.isWaiting) return 'waiting';
        return 'playing';
    }

    subscribe(listener: (change: PlaybackChange) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    // --- controls ----------------------------------------------------------------------------------------------------

    play(): void {
        this.followHead = false;
        const player = this.current;
        if (player?.isFinished && player.isEnded && !player.options.loop) {
            player.restart();
            this.show();
        }
        if (this.isPlaying) return;
        this.isPlaying = true;
        this.schedule();
        this.emit('state');
    }

    pause(): void {
        if (!this.isPlaying) return;
        this.isPlaying = false;
        this.unschedule();
        this.emit('state');
    }

    toggle(): void {
        if (this.isPlaying) this.pause();
        else this.play();
    }

    restart(): void {
        if (!this.current) return;
        this.followHead = false;
        this.current.restart();
        this.show();
        this.emit('state');
    }

    /** Jump to `ms` of playback; playing or paused stays as it was. */
    seek(ms: number): void {
        if (!this.current) return;
        this.followHead = false;
        this.current.seek(ms);
        this.show();
        this.emit('state');
    }

    /** Show everything read so far, settled. */
    skipToEnd(): void {
        if (!this.current) return;
        this.current.seek(Math.max(0, this.current.duration - 1));
        this.show();
        this.emit('state');
    }

    setSpeed(speed: number): void {
        this.speedValue = speed;
        this.current?.setSpeed(speed);
        this.emit('state');
    }

    destroy(): void {
        this.unschedule();
        this.stop?.();
        this.stop = null;
        this.query?.removeEventListener('change', this.onMotion);
        this.listeners.clear();
    }

    // --- inside ------------------------------------------------------------------------------------------------------

    private get reduced(): boolean {
        return (this.options.reducedMotion ?? 'respect') === 'respect' && (this.query?.matches ?? false);
    }

    private restartPlayer(): void {
        this.stop?.();
        this.stop = null;
        if (!this.source) {
            this.current = null;
            this.shown = EMPTY_FRAME;
            this.emit('frame');
            this.emit('state');
            return;
        }
        const { autoPlay: _autoPlay, reducedMotion: _reducedMotion, startAt = 0, speed: _speed, ...playerOptions } = this.options;
        const next = new Player({ ...playerOptions, speed: this.speedValue });
        this.current = next;
        // Where to start, until the log has reached it (or ended short of it).
        let start = startAt > 0 ? startAt : undefined;
        next.subscribe(() => {
            if (this.current !== next) return;
            if (this.followHead) {
                next.seek(Math.max(0, next.duration - 1));
                this.show();
            } else if (start !== undefined && (next.duration > start || next.isEnded)) {
                next.seek(Math.min(start, Math.max(0, next.duration - 1)));
                start = undefined;
                this.show();
            }
            this.emit('state');
        });
        this.stop = next.connect(this.source);
        this.show();
        this.emit('state');
        if (this.isPlaying) this.schedule();
    }

    private motionChanged(): void {
        if (this.reduced && !this.isPlaying) {
            this.followHead = true;
            if (this.current) {
                this.current.seek(Math.max(0, this.current.duration - 1));
                this.show();
            }
        }
    }

    /** Shows the player's frame now; emits when it changed. */
    private show(): void {
        if (!this.current) return;
        const next = this.current.frame();
        if (next.key === this.shown.key && this.shown !== EMPTY_FRAME) return;
        this.shown = next;
        this.emit('frame');
    }

    private schedule(): void {
        if (this.handle !== undefined || !this.current) return;
        this.last = undefined;
        const tick = (now: number) => {
            this.handle = undefined;
            const player = this.current;
            if (!player || !this.isPlaying) return;
            if (this.last !== undefined) player.advance(Math.min(MAX_STEP, now - this.last));
            this.last = now;
            const before = this.shown.key;
            this.show();
            // Time moved even when the picture didn't: the state (position) changed.
            if (this.shown.key === before) this.emit('state');
            this.handle = this.env.requestFrame(tick);
        };
        this.handle = this.env.requestFrame(tick);
    }

    private unschedule(): void {
        if (this.handle !== undefined) this.env.cancelFrame(this.handle);
        this.handle = undefined;
        this.last = undefined;
    }

    private emit(change: PlaybackChange): void {
        for (const listener of this.listeners) listener(change);
    }
}
