import '@testing-library/jest-dom/vitest';
import { afterEach, vi } from 'vitest';
import { cleanup } from '@testing-library/react';

export let reducedMotion = false;
export const setReducedMotion = (value: boolean) => {
    reducedMotion = value;
};

Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: (query: string) => ({
        matches: query.includes('reduce') ? reducedMotion : false,
        media: query,
        addEventListener: () => {},
        removeEventListener: () => {},
        // The older names, which a real MediaQueryList still has (MUI's colour-scheme code calls them).
        addListener: () => {},
        removeListener: () => {},
    }),
});

afterEach(() => {
    cleanup();
    reducedMotion = false;
    vi.useRealTimers();
});
