import { useEffect, useRef, useState } from 'react';
import type { Theme } from '@mui/material/styles';

/**
 * **Whether a box is wider inside than out** — the scrolling frame of a
 * code block or a prose table, measured now and whenever it (or `content`)
 * changes size. What makes the frame a named, focusable region only while it
 * actually scrolls: a frame with nothing to scroll is no keyboard stop.
 * Off (`enabled` false), it measures nothing and says no.
 */
export const useInlineOverflow = <T extends HTMLElement>(enabled: boolean, content: unknown) => {
    const ref = useRef<T>(null);
    const [overflows, setOverflows] = useState(false);
    useEffect(() => {
        const element = ref.current;
        if (!enabled || element === null) {
            setOverflows(false);
            return;
        }
        const measure = () => setOverflows(element.scrollWidth > element.clientWidth + 1);
        measure();
        if (typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, [enabled, content]);
    return [ref, overflows] as const;
};

/**
 * The props that make a scrolling frame a **region** the keyboard can reach
 * and scroll — named, in the tab order, with the theme's focus ring —
 * while it overflows; none while it does not.
 */
export const scrollRegionProps = (overflows: boolean, label: string | undefined) =>
    overflows && label !== undefined ? ({ role: 'region', 'aria-label': label, tabIndex: 0 } as const) : {};

/** The focus ring of a scrolling region (`scrollRegionProps`), drawn inside its edge. */
export const scrollRegionFocus = (theme: Theme) => ({ '&:focus-visible': { ...theme.mixins.focusRing, outlineOffset: -2 } });
