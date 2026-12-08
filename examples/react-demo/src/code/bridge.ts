/**
 * What the sidebar drives: React's TranscriptPlayerControls and the <conversation-player> element both have it.
 */
export interface PreviewControls {
    readonly position: number;
    readonly duration: number;
    readonly playing: boolean;
    readonly live: boolean;
    readonly status: string;
    /** The core player; `isEnded`: the log has been read to its end. */
    readonly player: { readonly isEnded: boolean } | null;
    play(): void;
    pause(): void;
    toggle(): void;
    restart(): void;
    seek(ms: number): void;
    skipToEnd(): void;
}

/*
  How the code page reaches the player inside the preview, whatever code the editor holds. In the React preview,
  `useTranscriptPlayer` and `TranscriptPlayer` are the library's own, wrapped to report their controls here
  (runner.ts); in the HTML preview, the <conversation-player> element reports itself (HtmlPreview.tsx). The code
  itself runs unchanged. The sidebar's controls read and drive the player through this, and a
  re-run of the code (an option, an edit) resumes where the reader left the previous one: the same position, playing
  or paused as it was (design decision 10).
*/

type Listener = () => void;

/** Where the reader left the preview, carried into the next run. */
interface Resume {
    position: number;
    playing: boolean;
}

export class PreviewBridge {
    private owner: object | null = null;
    private controls: PreviewControls | null = null;
    private listeners = new Set<Listener>();
    private resume: Resume | null = null;
    /** The owner the resume has been applied to (once per run). */
    private resumed: object | null = null;
    private revision = 0;

    /** The preview's player: its controls as of its last render, or null when the code shows none. */
    get current(): PreviewControls | null {
        return this.controls;
    }

    /** For useSyncExternalStore: changes whenever the player reports. */
    get version(): number {
        return this.revision;
    }

    subscribe = (listener: Listener): (() => void) => {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    };

    /**
     * A player in the preview reports its controls (on every render). The first player to report is the one the
     * sidebar drives; another one, while it lives, is left alone.
     */
    report(owner: object, controls: PreviewControls): void {
        if (this.owner && this.owner !== owner) return;
        this.owner = owner;
        this.controls = controls;
        this.applyResume(owner, controls);
        this.changed();
    }

    /** A player left the preview (its run ended): remember where it was for the next one. */
    leave(owner: object): void {
        if (this.owner !== owner) return;
        if (this.controls?.player) this.resume = { position: this.controls.position, playing: this.controls.playing };
        this.owner = null;
        this.controls = null;
        this.changed();
    }

    /** Forget where the reader was: the next run starts as its code says (a new log, say). */
    forget(): void {
        this.resume = null;
    }

    private applyResume(owner: object, controls: PreviewControls): void {
        const resume = this.resume;
        if (!resume || this.resumed === owner || !controls.player) return;
        // Wait until the log reaches the position (or has ended short of it).
        if (controls.duration <= resume.position && !controls.player.isEnded) return;
        this.resumed = owner;
        this.resume = null;
        controls.seek(Math.min(resume.position, Math.max(0, controls.duration - 1)));
        if (resume.playing && !controls.playing) controls.play();
        if (!resume.playing && controls.playing) controls.pause();
    }

    private changed(): void {
        this.revision += 1;
        for (const listener of this.listeners) listener();
    }
}
