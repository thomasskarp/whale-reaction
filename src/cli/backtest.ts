// Counts how the frozen cohort reacted to one news event and writes the proof bundle.
// Usage: HELIUS_API_KEY=... node src/cli/backtest.ts <event-id>

import { mkdirSync, writeFileSync } from "node:fs";
import { loadRules, readJson, ROOT } from "../config.ts";
import { countFlows } from "../count/countFlows.ts";
import { resolveMarkets, type NewsEvent } from "../resolve/resolve.ts";
import { HeliusHistory } from "../sources/helius.ts";
import { averagePrice, fetchSolPrices, priceFn } from "../sources/pyth.ts";
import type { NormTx } from "../types.ts";

const eventId = process.argv[2];
const { events } = readJson<{ events: NewsEvent[] }>("data/events.json");
const event = events.find((e) => e.id === eventId);
if (!event) {
  console.error(`unknown event "${eventId}". Options: ${events.map((e) => e.id).join(", ")}`);
  process.exit(1);
}

const { rules, raw } = loadRules();
const cohort = readJson<{ wallets: string[]; hash: string }>("data/cohort-frozen.json");
const { addresses } = readJson<{ addresses: Array<{ address: string }> }>("data/exchanges.json");

const at = Math.floor(Date.parse(event.at) / 1000);
const w = { from: at, to: at + rules.counting.windowHours * 3_600 };
if (w.to > Date.now() / 1000) {
  console.error("the window has not finished yet");
  process.exit(1);
}

const helius = new HeliusHistory(process.env.HELIUS_API_KEY ?? "");
const txs: NormTx[] = [];
for (const wallet of cohort.wallets) txs.push(...(await helius.getTransactions(wallet, w.from, w.to)));

const series = await fetchSolPrices(w.from - 300, w.to);
const { items, totals } = countFlows({
  txs,
  window: w,
  cohort: new Set(cohort.wallets),
  exchanges: new Set(addresses.map((a) => a.address)),
  solPrice: priceFn(series),
  minTradeUsd: rules.counting.minTradeUsd,
});

const bundle = resolveMarkets({
  event,
  window: w,
  cohortHash: cohort.hash,
  cohortSize: cohort.wallets.length,
  rulesJson: raw,
  items,
  totals,
  price: {
    atNews: priceFn(series)(at),
    windowEndAverage: averagePrice(series, w.to - rules.markets.C.priceAverageMinutes * 60, w.to),
  },
  params: rules.markets.B,
  now: new Date(),
});

mkdirSync(new URL("proofs/", ROOT), { recursive: true });
writeFileSync(new URL(`proofs/proof-${event.id}.json`, ROOT), JSON.stringify(bundle, null, 2));
console.log(JSON.stringify({ totals: bundle.totals, outcomes: bundle.outcomes }, null, 2));
