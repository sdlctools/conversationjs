/*
  What a request would cost at the Claude API's list prices, and each
  model's context window.

  Every figure is API-equivalent: what the tokens would cost on the Claude
  API (first party, global routing). On a Pro/Max subscription it is not a
  bill: read it as a relative measure of how much of the plan's windows the
  work used. A model with no price has no estimate (undefined), never $0.

  Source: platform.claude.com/docs/en/about-claude/pricing, read 2026-11-29.
  Prices change; pass your own table (`prices` option) to override.
*/

/** Dollars per million tokens. */
export interface TokenPrices {
    input: number;
    cacheWrite5m: number;
    cacheWrite1h: number;
    cacheRead: number;
    output: number;
}

export interface ModelPrice extends TokenPrices {
    /**
     * Prices for long prompts: a request whose prompt (input + cache reads +
     * cache writes) is over `above` tokens pays these instead (Claude Haiku 5.5).
     */
    longPrompt?: TokenPrices & { above: number };
    /** Fast mode (`usage.speed: "fast"`) multiplies every price by this. */
    fastMultiplier?: number;
    /** US-only inference (`usage.inference_geo: "us"`) multiplies every price by 1.1 on Claude 4.6 and later. */
    usGeo?: boolean;
}

export type PriceTable = Record<string, ModelPrice>;

/** Dollars per web search (server tool), on top of tokens. */
export const WEB_SEARCH_USD = 10 / 1000;
export const US_GEO_MULTIPLIER = 1.1;
export const PRICES_AS_OF = '2026-11-29';

const p = (input: number, cacheWrite5m: number, cacheWrite1h: number, cacheRead: number, output: number, extra: Partial<ModelPrice> = {}): ModelPrice => ({
    input,
    cacheWrite5m,
    cacheWrite1h,
    cacheRead,
    output,
    ...extra,
});
const NEW = { usGeo: true } as const;

/** The Claude API's list prices per million tokens: input, 5-minute cache write, 1-hour cache write, cache read, output. */
export const DEFAULT_PRICES: PriceTable = {
    'claude-fable-5-2': p(8, 10, 16, 0.2, 40, { ...NEW, fastMultiplier: 2 }),
    'claude-mythos-5-2': p(8, 10, 16, 0.2, 40, { ...NEW, fastMultiplier: 2 }),
    'claude-fable-5-1': p(10, 12.5, 20, 0.25, 50, NEW),
    'claude-mythos-5-1': p(10, 12.5, 20, 0.25, 50, NEW),
    'claude-fable-5': p(10, 12.5, 20, 1, 50, NEW),
    'claude-mythos-5': p(10, 12.5, 20, 1, 50, NEW),
    'claude-opus-5-5': p(4, 5, 8, 0.2, 20, { ...NEW, fastMultiplier: 2 }),
    'claude-opus-5': p(5, 6.25, 10, 0.5, 25, { ...NEW, fastMultiplier: 2 }),
    'claude-opus-4-8': p(5, 6.25, 10, 0.5, 25, { ...NEW, fastMultiplier: 2 }),
    'claude-opus-4-7': p(5, 6.25, 10, 0.5, 25, NEW),
    'claude-opus-4-6': p(5, 6.25, 10, 0.5, 25, NEW),
    'claude-opus-4-5': p(5, 6.25, 10, 0.5, 25),
    'claude-opus-4-1': p(15, 18.75, 30, 1.5, 75),
    'claude-opus-4': p(15, 18.75, 30, 1.5, 75),
    'claude-sonnet-5-5': p(2, 2.5, 4, 0.1, 10, NEW),
    'claude-sonnet-5': p(2, 2.5, 4, 0.2, 10, NEW),
    'claude-sonnet-4-6': p(3, 3.75, 6, 0.3, 15, NEW),
    'claude-sonnet-4-5': p(3, 3.75, 6, 0.3, 15),
    'claude-sonnet-4': p(3, 3.75, 6, 0.3, 15),
    'claude-haiku-5-5': p(0.1, 0.125, 0.2, 0.01, 0.5, {
        ...NEW,
        longPrompt: { above: 100_000, input: 0.5, cacheWrite5m: 0.625, cacheWrite1h: 1, cacheRead: 0.05, output: 2.5 },
    }),
    'claude-haiku-4-5': p(1, 1.25, 2, 0.1, 5),
};

/** Context windows, in tokens. Claude 4.6 and later (but Haiku 4.5) have 1M; a `[1m]` model id asks for 1M too. */
export const DEFAULT_CONTEXT_WINDOWS: Record<string, number> = {
    'claude-fable-5-2': 1_000_000,
    'claude-mythos-5-2': 1_000_000,
    'claude-fable-5-1': 1_000_000,
    'claude-mythos-5-1': 1_000_000,
    'claude-fable-5': 1_000_000,
    'claude-mythos-5': 1_000_000,
    'claude-opus-5-5': 1_000_000,
    'claude-opus-5': 1_000_000,
    'claude-opus-4-8': 1_000_000,
    'claude-opus-4-7': 1_000_000,
    'claude-opus-4-6': 1_000_000,
    'claude-opus-4-5': 200_000,
    'claude-opus-4-1': 200_000,
    'claude-opus-4': 200_000,
    'claude-sonnet-5-5': 1_000_000,
    'claude-sonnet-5': 1_000_000,
    'claude-sonnet-4-6': 1_000_000,
    'claude-sonnet-4-5': 200_000,
    'claude-sonnet-4': 200_000,
    'claude-haiku-5-5': 1_000_000,
    'claude-haiku-4-5': 200_000,
};

/**
 * A model id as the price table names it: `claude-opus-5-5[1m]`,
 * `claude-sonnet-4-5-20250929`, `us.anthropic.claude-opus-4-1-20250805-v1:0`
 * and `claude-opus-4-5@20251101` are priced as their base models.
 */
export const baseModel = (model: string): string =>
    model
        .trim()
        .replace(/\[.*\]$/, '')
        .replace(/^(?:[a-z]{2,4}\.)?anthropic\./, '')
        .replace(/-v\d+(?::\d+)?$/, '')
        .replace(/[@-]\d{8}$/, '');

export const priceOf = (model: string, prices: PriceTable = DEFAULT_PRICES): ModelPrice | undefined => prices[model] ?? prices[baseModel(model)];

/** The model's context window, if known: 1M for a `[1m]` id, else the table's. */
export const contextWindowOf = (model: string, windows: Record<string, number> = DEFAULT_CONTEXT_WINDOWS): number | undefined => {
    if (/\[1m\]$/i.test(model.trim())) return 1_000_000;
    return windows[model] ?? windows[baseModel(model)];
};

/** A request's tokens, by how they are billed. */
export interface TokenUsage {
    /** Uncached input. */
    input: number;
    cacheRead: number;
    cacheWrite5m: number;
    cacheWrite1h: number;
    output: number;
}

export const emptyUsage = (): TokenUsage => ({ input: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0, output: 0 });

export const addUsage = (into: TokenUsage, add: TokenUsage): TokenUsage => {
    into.input += add.input;
    into.cacheRead += add.cacheRead;
    into.cacheWrite5m += add.cacheWrite5m;
    into.cacheWrite1h += add.cacheWrite1h;
    into.output += add.output;
    return into;
};

/** The whole prompt a request sent: uncached input + cache read + cache writes. The last request's is the conversation's size. */
export const promptTokens = (usage: TokenUsage): number => usage.input + usage.cacheRead + usage.cacheWrite5m + usage.cacheWrite1h;

export interface CostOptions {
    prices?: PriceTable;
    /** `usage.speed` ("fast" multiplies prices on models that have fast mode). */
    speed?: string;
    /** `usage.inference_geo` ("us" multiplies prices by 1.1 on Claude 4.6 and later). */
    geo?: string;
    webSearches?: number;
    /** The prompt length that picks a long-prompt tier, when `usage` is not one request (0: always the base tier). */
    promptTokensOverride?: number;
}

/** What one request cost, in dollars; undefined for a model without prices. */
export const requestCost = (usage: TokenUsage, model: string, options: CostOptions = {}): number | undefined => {
    const price = priceOf(model, options.prices);
    if (!price) return undefined;
    const prompt = options.promptTokensOverride ?? promptTokens(usage);
    const rates: TokenPrices = price.longPrompt && prompt > price.longPrompt.above ? price.longPrompt : price;
    let usd =
        (usage.input * rates.input +
            usage.cacheRead * rates.cacheRead +
            usage.cacheWrite5m * rates.cacheWrite5m +
            usage.cacheWrite1h * rates.cacheWrite1h +
            usage.output * rates.output) /
        1e6;
    if (options.speed === 'fast' && price.fastMultiplier) usd *= price.fastMultiplier;
    if (options.geo === 'us' && price.usGeo) usd *= US_GEO_MULTIPLIER;
    return usd + (options.webSearches ?? 0) * WEB_SEARCH_USD;
};
