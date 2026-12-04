# See what a session cost

A session's tokens, its cost at API prices, how full its context got against the model's window, its cache hits and
misses, its tools and its turns.

The cost is the API-equivalent price of the session's tokens: on a Pro or Max plan, read it as a measure of your use,
not a bill.

## On your machine

`computeStats` ([`@conversationjs/core`](../../packages/core)), in an empty scratch folder:

```sh
npm init -y && npm install @conversationjs/core@0.1
node --input-type=module -e "
import { readFileSync } from 'node:fs';
import { computeStats } from '@conversationjs/core';
const s = computeStats(readFileSync(process.argv[1], 'utf8'));
console.log({ usd: s.cost.usd, complete: s.cost.complete, turns: s.turns.length, context: s.context.current, contextPercent: s.context.percent });
" session.jsonl
```

| Field                         | What it holds                                                               |
| ----------------------------- | --------------------------------------------------------------------------- |
| `cost.usd`                    | the API-equivalent price, in dollars                                        |
| `cost.complete`               | false when a model in the session has no known price                        |
| `context.current`, `.percent` | the conversation's size now, and its share of the model's window            |
| `tokens`, `cache`             | input, output and cache tokens; cache hits and misses                       |
| `tools`, `turns`              | each tool's calls; each turn's requests, tokens, cost, context and duration |

`StatsTracker` gives the same as of any moment while the session plays. How it counts, and how it was checked against
Claude Code's own figures: the package's README.

## Online, on conversationjs.dev

The [player](https://conversationjs.dev) shows the stats under the terminal as the session plays: the tokens, the cost
and the context as of that moment, and the session's totals. Open your log with **Open a .jsonl file…**, or drop it
on the terminal. It stays in your browser: nothing is uploaded.
