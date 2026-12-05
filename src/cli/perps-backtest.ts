// How did the frozen perps cohort react to one news event?
// Reads the history of each whale's position accounts in the window, decodes the
// Jupiter Perps events, resolves markets A/B/C and writes the proof bundle.
// Also counts the same-length window right BEFORE the news, as a baseline.
// Usage: HELIUS_API_KEY=... node src/cli/perps-backtest.ts <event-id>

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { loadRules, readJson, ROOT } from "../config.ts";
import { countPerps } from "../count/perpsReaction.ts";
import { resolvePerps } from "../resolve/perps.ts";
import type { NewsEvent } from "../resolve/resolve.ts";
import { CUSTODY, eventDecoder, eventsFromTx, type IdlEvent, type PerpEvent } from "../perps/jupiter.ts";
import { SolanaRpc, mapLimit } from "../perps/rpc.ts";
import { BACKTEST_PRICE_SOURCE, averagePrice, fetchSolPrices, priceFn } from "../sources/pyth.ts";

const eventId = process.argv[2];
const { events } = readJson<{ events: NewsEvent[] }>("data/events.json");
const news = events.find((e) => e.id === eventId);
if (!news) {
  console.error(`unknown event "${eventId}". Options: ${events.map((e) => e.id).join(", ")}`);
  process.exit(1);
}

const { rules, raw } = loadRules();
const cfg = rules.perps;
const cohort = readJson<{
  hash: string;
  frozenAt: string;
  wallets: string[];
  members: Array<{ wallet: string; positions: Array<{ address: string; custody: string }> }>;
}>("data/perps-cohort-frozen.json");

const at = Math.floor(Date.parse(news.at) / 1000);
const span = cfg.windowHours * 3_600;
const w = { from: at, to: at + span };
const baseline = { from: at - span, to: at };
if (w.to > Date.now() / 1000) {
  console.error("the window has not finished yet");
  process.exit(1);
}

const rpc = new SolanaRpc(process.env.HELIUS_API_KEY ?? "");
const idl = readJson<{ events: IdlEvent[] }>("data/jupiter-perps-idl.json");
const decode = eventDecoder(idl.events);
const marketList = cfg.markets as Array<keyof typeof CUSTODY>; // SOL only (decided 2026-12-02)
const markets = new Set<string>(marketList);
const custodies = new Set<string>(marketList.map((m) => CUSTODY[m]));

// Position accounts of the cohort in the chosen markets.
const positions = cohort.members.flatMap((m) => m.positions.filter((p) => markets.has(p.custody)).map((p) => p.address));
console.log(`cohort ${cohort.wallets.length} whales (frozen ${cohort.frozenAt}), ${positions.length} position accounts in ${[...markets].join(",")}`);

// Signatures for baseline + event window, then decode each transaction once.
const sigs = new Map<string, number>();
await mapLimit(positions, 4, async (addr) => {
  for (const s of await rpc.signatures(addr, baseline.from, w.to, 30)) if (!s.err) sigs.set(s.signature, s.blockTime);
});
console.log(`transactions to decode: ${sigs.size}`);
const all: PerpEvent[] = (
  await mapLimit([...sigs.keys()], 4, async (sig) => {
    const tx = await rpc.transaction(sig);
    return tx ? eventsFromTx(tx, decode) : [];
  })
).flat();

mkdirSync(new URL("out/", ROOT), { recursive: true });
writeFileSync(new URL(`out/perps-events-${news.id}.json`, ROOT), JSON.stringify(all));

const cohortSet = new Set(cohort.wallets);
const params = { cohort: cohortSet, custodies, minNetChangeUsd: cfg.minNetChangeUsd, events: all };
const after = countPerps({ ...params, window: w });
const before = countPerps({ ...params, window: baseline });

// Market C: live events use the Pyth readings taken on-chain at the news time and at
// the window end (src/cli/record-pyth.ts). Past events fall back to Binance.
const readingsFile = new URL("data/pyth-readings.json", ROOT);
const readings = existsSync(readingsFile)
  ? ((JSON.parse(readFileSync(readingsFile, "utf8")) as Record<string, Array<{ label: string; price: number; slot: number }>>)[news.id] ?? [])
  : [];
const pythNews = readings.find((r) => r.label === "news");
const pythEnd = readings.filter((r) => r.label === "end").at(-1);
let price: { atNews: number; windowEndAverage: number; source: string };
if (pythNews && pythEnd) {
  price = {
    atNews: pythNews.price,
    windowEndAverage: pythEnd.price,
    source: `Pyth SOL/USD account on Solana, read at slots ${pythNews.slot} and ${pythEnd.slot} (data/pyth-readings.json)`,
  };
} else {
  const series = await fetchSolPrices(baseline.from - 300, w.to);
  price = {
    atNews: priceFn(series)(at),
    windowEndAverage: averagePrice(series, w.to - rules.markets.C.priceAverageMinutes * 60, w.to),
    source: BACKTEST_PRICE_SOURCE,
  };
}
const proof = resolvePerps({
  event: news,
  window: w,
  cohortHash: cohort.hash,
  cohortSize: cohort.wallets.length,
  rulesJson: raw,
  markets: [...markets],
  moves: after.moves,
  items: after.items,
  totals: after.totals,
  price,
  baselineLiquidatedUsd: before.totals.liquidatedUsd,
  now: new Date(),
});

mkdirSync(new URL("proofs/", ROOT), { recursive: true });
writeFileSync(new URL(`proofs/perps-${news.id}.json`, ROOT), JSON.stringify({ ...proof, baseline: before.totals }, null, 1));
const fmt = (t: typeof after.totals) =>
  `up ${t.whalesUp} / down ${t.whalesDown} / flat ${t.whalesFlat} | net long ${Math.round(t.netLongChangeUsd).toLocaleString()} USD | liquidated ${Math.round(t.liquidatedUsd).toLocaleString()} USD | events ${t.eventsCounted}`;
console.log(`24h BEFORE: ${fmt(before.totals)}`);
console.log(`24h AFTER : ${fmt(after.totals)}`);
console.log(`price: ${proof.price.atNews.toFixed(2)} -> ${proof.price.windowEndAverage.toFixed(2)}`);
console.log(`outcomes: ${JSON.stringify(proof.outcomes)}`);
console.log(`requests: ${rpc.requests}`);
