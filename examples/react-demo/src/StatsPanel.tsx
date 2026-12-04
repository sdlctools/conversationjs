import { formatDuration, formatTokens, promptTokens, type ConversationStats, type StatsPoint } from '@conversationjs/react';

/*
  The conversation's figures beside the terminal: "at this point" follows
  the replay (the context as it was on screen), "whole log" is everything
  read so far.
*/

const usd = (value: number | undefined) => (value === undefined ? '—' : value < 0.01 && value > 0 ? `$${value.toFixed(4)}` : `$${value.toFixed(2)}`);
const tokens = (value: number) => formatTokens(Math.round(value));
const percent = (value: number | undefined, digits = 1) => (value === undefined ? '' : `${value.toFixed(digits)}%`);
const when = (ms: number | undefined) => (ms === undefined ? '—' : new Date(ms).toLocaleTimeString());

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <>
        <dt>{label}</dt>
        <dd>{children}</dd>
    </>
);

export const StatsPanel = ({ now, total }: { now: StatsPoint; total: ConversationStats }) => {
    const { cost, context, cache, counts, time, tokens: t, tools, rateLimits, reported } = total;
    const outputNote = t.outputComplete ? '' : ' (partial in stream-json until the result)';
    return (
        <section className="stats" aria-label="Conversation stats" data-testid="stats-panel">
            <div>
                <h3>At this point</h3>
                <dl>
                    <Row label="Context">
                        <strong data-testid="stats-now-context">{tokens(now.context)}</strong>
                        {now.window ? ` of ${tokens(now.window)} (${percent(now.percent)})` : ''}
                    </Row>
                    <Row label="Claude Code shows">
                        <span data-testid="stats-now-tokens">{now.tokens} tokens</span>
                    </Row>
                    <Row label="Turn · requests">
                        {now.turn} · {now.requests}
                    </Row>
                    <Row label="Tokens">
                        {tokens(promptTokens(now.usage))} sent · {tokens(now.usage.output)} out
                    </Row>
                    <Row label="Cost so far">{usd(now.costUsd)}</Row>
                </dl>
            </div>
            <div>
                <h3>{total.skipped ? 'What was loaded' : 'Whole log'}</h3>
                {total.skipped && (
                    <p className="stats-note" data-testid="stats-partial">
                        Loaded from turn {(total.skipped.turns ?? 0) + 1}: the {total.skipped.turns ?? ''} turns before it (
                        {Math.round(total.skipped.bytes / 1024)} KB of log) aren't counted. The context and Claude Code's counter are exact.
                    </p>
                )}
                <dl>
                    <Row label="Cost">
                        <strong data-testid="stats-total-cost">{usd(cost.usd)}</strong>
                        {cost.basis === 'reported' ? ' (from the final totals)' : ''}
                        {cost.complete ? '' : ` · no prices for ${cost.unpricedModels.join(', ')}`}
                        {cost.subagentUsd > 0 ? ` · sub-agents ${usd(cost.subagentUsd)}` : ''}
                    </Row>
                    {reported?.costUsd !== undefined && (
                        <Row label="Claude Code says">
                            {usd(reported.costUsd)} ({reported.source})
                        </Row>
                    )}
                    <Row label="Claude Code shows">{context.tokens} tokens</Row>
                    <Row label="Context now · peak">
                        {tokens(context.current)} · {tokens(context.peak)}
                        {context.window ? ` of ${tokens(context.window)}` : ''}
                    </Row>
                    <Row label="Tokens">
                        {tokens(t.main.input)} input · {tokens(t.main.cacheRead)} cache read · {tokens(t.main.cacheWrite5m + t.main.cacheWrite1h)} cache write ·{' '}
                        {tokens(t.main.output)} output{outputNote}
                    </Row>
                    <Row label="Cache">
                        {percent(cache.hitRate * 100, 0)} read from the cache
                        {cache.misses.length ? ` · ${cache.misses.length} miss${cache.misses.length === 1 ? '' : 'es'}` : ''}
                        {cache.warmUntil ? ` · warm until ${when(cache.warmUntil)}` : ''}
                    </Row>
                    <Row label="Turns">
                        {counts.prompts} prompts · {counts.turns} turns · {counts.requests} requests · worked {formatDuration(time.activeMs / 1000)}
                    </Row>
                    <Row label="Tools">
                        {tools.calls} calls{tools.errors ? `, ${tools.errors} failed` : ''}
                        {tools.byName.length
                            ? ` · ${tools.byName
                                  .slice(0, 4)
                                  .map((tool) => `${tool.name} ${tool.calls}`)
                                  .join(', ')}`
                            : ''}
                    </Row>
                    {context.compactions.length > 0 && (
                        <Row label="Compactions">{context.compactions.map((c) => `${tokens(c.preTokens ?? 0)} → ${tokens(c.postTokens ?? 0)}`).join(', ')}</Row>
                    )}
                    {rateLimits?.fiveHour && (
                        <Row label="Plan windows">
                            5-hour {percent(rateLimits.fiveHour.utilization * 100, 0)}
                            {rateLimits.sevenDay ? ` · 7-day ${percent(rateLimits.sevenDay.utilization * 100, 0)}` : ''}
                        </Row>
                    )}
                </dl>
            </div>
        </section>
    );
};
