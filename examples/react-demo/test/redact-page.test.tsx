import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RedactPage } from '../src/redact/RedactPage';
import { commandFor, DEFAULT_CHOICES } from '../src/redact/options';
import { SiteTheme } from '../src/shell/SiteTheme';
import { expectNoAxeViolations } from '../src/test/axe';

/*
  Redact (/redact, CVJ-82): the page redacts its sample (a made-up log with planted, fake secrets) in jsdom, which has
  no Workers, so it redacts in the page. Every choice reruns it.
*/

const SAMPLE = readFileSync(resolve(__dirname, '../public/redact-sample.jsonl'), 'utf8');

beforeEach(() => {
    vi.stubGlobal(
        'fetch',
        vi.fn(async (input: RequestInfo | URL) => (String(input).endsWith('redact-sample.jsonl') ? new Response(SAMPLE) : new Response('', { status: 404 }))),
    );
    // The download link's object URL.
    URL.createObjectURL = vi.fn(() => 'blob:redacted');
    URL.revokeObjectURL = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

const renderPage = () =>
    render(
        <SiteTheme>
            <RedactPage />
        </SiteTheme>,
    );

const findings = () => screen.getByRole('table', { name: /What was masked/ });
const status = () => screen.getByText(/values? masked/);

describe('Redact', () => {
    it('redacts the sample with the defaults: what a reader never sees out, secrets, emails and home folders masked', async () => {
        renderPage();
        await waitFor(() => expect(status().textContent).toMatch(/5 values masked/));
        const rules = within(findings())
            .getAllByRole('row')
            .slice(1)
            .map((row) => row.querySelectorAll('td')[1]?.textContent);
        expect(rules).toEqual(['home', 'email', 'aws-access-key', 'secret-assignment', 'auth-header']);
        // The log opens whole, at its end, to be read.
        const position = screen.getByRole('slider', { name: 'Position' }) as HTMLInputElement;
        // Loaded (a slider of more than its placeholder 0..1), and at the end.
        await waitFor(() => {
            expect(Number(position.max)).toBeGreaterThan(1);
            expect(Number(position.value)).toBeGreaterThanOrEqual(Number(position.max) - 1);
        });
        // The values stay hidden until asked for.
        expect(findings().textContent).not.toContain('AKIAIOSFODNN7EXAMPLE');
        fireEvent.click(screen.getByRole('tab', { name: /Taken out/ }));
        expect(screen.getByText('1 session-owner records')).toBeTruthy();
        expect(screen.getByText('1 thinking blocks')).toBeTruthy();
        expect(screen.getByRole('link', { name: /Download redact-sample.redacted.jsonl/ })).toBeTruthy();
    });

    it('reruns on every choice: a rule off, a value kept, a pattern added', async () => {
        renderPage();
        await waitFor(() => expect(status().textContent).toMatch(/5 values masked/));

        fireEvent.click(screen.getByRole('checkbox', { name: /^auth-header/ }));
        await waitFor(() => expect(status().textContent).toMatch(/4 values masked/));

        fireEvent.click(screen.getByRole('checkbox', { name: 'Mask this email value' }));
        await waitFor(() => expect(status().textContent).toMatch(/3 values masked/));
        // The kept value stays listed, unticked, to be masked again.
        expect((screen.getByRole('checkbox', { name: 'Mask this email value' }) as HTMLInputElement).checked).toBe(false);

        fireEvent.change(screen.getByRole('textbox', { name: /Your own/ }), { target: { value: 'Acme Shop' } });
        await waitFor(() => expect(status().textContent).toMatch(/4 values masked/));
        expect(screen.getByText(/--skip auth-header --keep ann.lee@acme-shop.example --mask 'Acme Shop'/)).toBeTruthy();
    });

    it('shows a value on request, and says what is wrong with a bad pattern', async () => {
        renderPage();
        await waitFor(() => expect(status().textContent).toMatch(/5 values masked/));
        const row = within(findings())
            .getAllByRole('row')
            .find((tr) => tr.textContent?.includes('aws-access-key'))!;
        fireEvent.click(within(row).getByRole('button', { name: 'Show' }));
        expect(row.textContent).toContain('AKIAIOSFODNN7EXAMPLE');

        fireEvent.change(screen.getByRole('textbox', { name: /Your own/ }), { target: { value: '(' } });
        await waitFor(() => expect(screen.getByText(/Invalid regular expression/)).toBeTruthy());
    });

    it('moves the player to a finding', async () => {
        renderPage();
        await waitFor(() => expect(status().textContent).toMatch(/5 values masked/));
        const row = within(findings())
            .getAllByRole('row')
            .find((tr) => tr.textContent?.includes('auth-header'))!;
        const position = screen.getByRole('slider', { name: 'Position' }) as HTMLInputElement;
        await waitFor(() => expect(Number(position.max)).toBeGreaterThan(1));
        await act(async () => fireEvent.click(within(row).getByRole('button', { name: 'Go to it' })));
        await waitFor(() => expect(Number(position.value)).toBeGreaterThan(0));
    });

    it('has no accessibility violations', async () => {
        const { container } = renderPage();
        await waitFor(() => expect(status().textContent).toMatch(/5 values masked/));
        await expectNoAxeViolations(container);
    });
});

describe("the page's command", () => {
    it('says what the choices say, quoted for a shell', () => {
        expect(commandFor(DEFAULT_CHOICES, 'my log.jsonl')).toBe(
            "npx --yes -p @conversationjs/redact@0.1 conversationjs-redact 'my log.jsonl' -o 'my log.redacted.jsonl' --viewable-only --drop thinking --emails --home",
        );
        expect(commandFor({ ...DEFAULT_CHOICES, viewableOnly: false, drop: new Set(), emails: false, home: false, masks: "it's\n\nx+" }, 'a.jsonl')).toBe(
            "npx --yes -p @conversationjs/redact@0.1 conversationjs-redact a.jsonl -o a.redacted.jsonl --mask 'it'\\''s' --mask x+",
        );
    });
});
