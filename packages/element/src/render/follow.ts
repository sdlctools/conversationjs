/*
  Terminal-like scrolling for a container whose content grows (the React package's useFollowOutput, without React):
  while the reader is at the bottom, new output keeps it there; once they scroll up, it stays where they put it while
  output keeps arriving below; back at the bottom, it follows again.

  The intent to leave is read from the input itself (wheel up, keys that scroll up, a touch drag, dragging the
  scrollbar): output arrives several times a second, so a scroll event alone can't tell the reader's scroll from a
  render that landed between their first wheel tick and the scroll it causes.
*/

/** How close to the bottom counts as "at the bottom", in px. */
const SLACK = 4;
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);

export class FollowOutput {
    private following = true;
    /** The scrollTop we set last, to tell our own scroll events from the reader's. */
    private ours: number | undefined;
    private readonly detach: () => void;

    constructor(private readonly element: HTMLElement) {
        const leave = () => {
            this.following = false;
        };
        const atBottom = () => element.scrollHeight - element.clientHeight - element.scrollTop <= SLACK;
        const onWheel = (event: WheelEvent) => {
            if (event.deltaY < 0) leave();
        };
        const onKey = (event: KeyboardEvent) => {
            if (UP_KEYS.has(event.key) || (event.key === ' ' && event.shiftKey)) leave();
        };
        let touchY: number | undefined;
        const onTouchStart = (event: TouchEvent) => {
            touchY = event.touches[0]?.clientY;
        };
        const onTouchMove = (event: TouchEvent) => {
            const y = event.touches[0]?.clientY;
            // A finger moving down drags the content down: scrolling up.
            if (touchY !== undefined && y !== undefined && y > touchY + 2) leave();
        };
        const onScroll = () => {
            if (atBottom()) this.following = true;
            // Moved, not by us and not to the bottom: the scrollbar was dragged.
            else if (this.ours === undefined || Math.abs(element.scrollTop - this.ours) > 1) leave();
        };
        element.addEventListener('wheel', onWheel, { passive: true });
        element.addEventListener('keydown', onKey);
        element.addEventListener('touchstart', onTouchStart, { passive: true });
        element.addEventListener('touchmove', onTouchMove, { passive: true });
        element.addEventListener('scroll', onScroll, { passive: true });
        this.detach = () => {
            element.removeEventListener('wheel', onWheel);
            element.removeEventListener('keydown', onKey);
            element.removeEventListener('touchstart', onTouchStart);
            element.removeEventListener('touchmove', onTouchMove);
            element.removeEventListener('scroll', onScroll);
        };
    }

    /** Whether it follows new output now. */
    get isFollowing(): boolean {
        return this.following;
    }

    /** Stop following: something was scrolled into view above the bottom (a search match). */
    leave(): void {
        this.following = false;
    }

    /** After new output: to the bottom, if following. */
    update(): void {
        if (this.following) this.toBottom();
    }

    /** Started over (a restart, a seek back): follow from the bottom again. */
    reset(): void {
        this.following = true;
        this.toBottom();
    }

    destroy(): void {
        this.detach();
    }

    private toBottom(): void {
        this.element.scrollTop = this.element.scrollHeight;
        this.ours = this.element.scrollTop;
    }
}
