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
    }),
});

afterEach(() => {
    cleanup();
    reducedMotion = false;
    vi.useRealTimers();
});
