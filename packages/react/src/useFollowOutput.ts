import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

/*
  Terminal-like scrolling for a container whose content grows: while the
  reader is at the bottom, new output keeps it there; once they scroll up,
  it stays where they put it while output keeps arriving below; back at the
  bottom, it follows again.

  Scroll events alone can't tell: output arrives several times a second, so
  a render can land between the reader's first wheel tick and the scroll
  event it causes (smooth scrolling moves only a few pixels per frame) and
  snap them back down. So the intent to leave is read from the input
  itself — wheel up, keys that scroll up, a touch drag, dragging the
  scrollbar — and only reaching the bottom again re-attaches.
*/

/** How close to the bottom counts as "at the bottom", in px. */
const SLACK = 4;
const UP_KEYS = new Set(['ArrowUp', 'PageUp', 'Home']);

export interface FollowOutput {
    /** Whether the container is following new output now. */
    readonly following: () => boolean;
    /** Scroll to the bottom and follow again. */
    readonly follow: () => void;
    /** Stop following: something was scrolled into view above the bottom (a search match). */
    readonly leave: () => void;
}

/**
 * Keeps `ref`'s element at its bottom whenever `contentKey` changes, while
 * the reader is there. A change of `resetKey` (a restart, a seek back) makes
 * it follow again.
 */
export const useFollowOutput = (
    ref: RefObject<HTMLElement | null>,
    contentKey: unknown,
    options: { enabled?: boolean; resetKey?: unknown } = {},
): FollowOutput => {
    const enabled = options.enabled ?? true;
    const following = useRef(true);
    /** The scrollTop we set last, to tell our own scroll events from the reader's. */
    const ours = useRef<number | undefined>(undefined);

    const toBottom = (element: HTMLElement) => {
        element.scrollTop = element.scrollHeight;
        ours.current = element.scrollTop;
    };

    useEffect(() => {
        const element = ref.current;
        if (!element || !enabled) return undefined;
        const atBottom = () => element.scrollHeight - element.clientHeight - element.scrollTop <= SLACK;
        const leave = () => {
            following.current = false;
        };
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
            if (atBottom()) following.current = true;
            // Moved, not by us and not to the bottom: the scrollbar was dragged.
            else if (ours.current === undefined || Math.abs(element.scrollTop - ours.current) > 1) leave();
        };
        element.addEventListener('wheel', onWheel, { passive: true });
        element.addEventListener('keydown', onKey);
        element.addEventListener('touchstart', onTouchStart, { passive: true });
        element.addEventListener('touchmove', onTouchMove, { passive: true });
        element.addEventListener('scroll', onScroll, { passive: true });
        return () => {
            element.removeEventListener('wheel', onWheel);
            element.removeEventListener('keydown', onKey);
            element.removeEventListener('touchstart', onTouchStart);
            element.removeEventListener('touchmove', onTouchMove);
            element.removeEventListener('scroll', onScroll);
        };
    }, [ref, enabled]);

    // Started over (restart, seek back): follow from the bottom again.
    useLayoutEffect(() => {
        following.current = true;
    }, [options.resetKey]);

    useLayoutEffect(() => {
        const element = ref.current;
        if (enabled && element && following.current) toBottom(element);
    }, [ref, enabled, contentKey, options.resetKey]);

    return {
        following: () => following.current,
        follow: () => {
            following.current = true;
            if (ref.current) toBottom(ref.current);
        },
        leave: () => {
            following.current = false;
        },
    };
};
