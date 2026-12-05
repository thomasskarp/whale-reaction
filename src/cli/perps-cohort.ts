// Builds and freezes the perps cohort:
// all Jupiter Perps positions -> owners with the largest open size -> 30-day activity
// of their position accounts -> bot filter -> top N, frozen with a hash.
// Usage: HELIUS_API_KEY=... node src/cli/perps-cohort.ts

import { writeFileSync } from "node:fs";
import { loadRules, readJson, ROOT } from "../config.ts";
import { cohortHash } from "../cohort/selectCohort.ts";
import { neverSleeps, tooManyTx } from "../filter/signals.ts";
import { CUSTODY, type Position } from "../perps/jupiter.ts";
import { SolanaRpc, mapLimit } from "../perps/rpc.ts";
import type { Evidence, NormTx } from "../types.ts";

const { rules } = loadRules();
const cfg = rules.perps;
const rpc = new SolanaRpc(process.env.HELIUS_API_KEY ?? "");
const exchanges = new Set(readJson<{ addresses: Array<{ address: string }> }>("data/exchanges.json").addresses.map((a) => a.address));

const t0 = Date.now();
const all = await rpc.positions();
const open = all.filter((p) => p.sizeUsd > 0);
console.log(`positions: ${all.length} accounts, ${open.length} open (${((Date.now() - t0) / 1000).toFixed(0)}s)`);

// Market totals, as published context.
const custodyNames = Object.fromEntries(Object.entries(CUSTODY).map(([k, v]) => [v, k]));
const market: Record<string, { long: number; short: number; positions: number }> = {};
for (const p of open) {
  const m = (market[custodyNames[p.custody] ?? p.custody] ??= { long: 0, short: 0, positions: 0 });
  m.positions++;
  if (p.side === "long") m.long += p.sizeUsd;
  else m.short += p.sizeUsd;
}
console.log("open interest:", JSON.stringify(market, (_, v) => (typeof v === "number" ? Math.round(v) : v)));

const sizeBy = new Map<string, number>();
for (const p of open) sizeBy.set(p.owner, (sizeBy.get(p.owner) ?? 0) + p.sizeUsd);
const positionsBy = new Map<string, Position[]>();
for (const p of all) if (sizeBy.has(p.owner)) positionsBy.set(p.owner, [...(positionsBy.get(p.owner) ?? []), p]);

const candidates = [...sizeBy]
  .filter(([, s]) => s >= cfg.minOpenUsd)
  .sort((a, b) => b[1] - a[1]);
console.log(`candidates with >= $${cfg.minOpenUsd.toLocaleString()} open: ${candidates.length}`);

const now = Math.floor(Date.now() / 1000);
const w = { from: now - rules.botFilter.lookbackDays * 86_400, to: now };
const filterCfg = {
  ...rules.botFilter,
  maxTxPerDay: cfg.botFilter.maxPositionTxPerDay,
  neverSleeps: cfg.botFilter.neverSleeps,
};

interface Verdict {
  wallet: string;
  openUsd: number;
  positionTx30d: number;
  isBot: boolean;
  signals: Record<string, Evidence>;
  positions: Array<{ address: string; custody: string; side: string | null }>;
}

const verdicts = await mapLimit(candidates, 4, async ([wallet, openUsd]): Promise<Verdict> => {
  const positions = positionsBy.get(wallet) ?? [];
  const sigs = new Map<string, number>();
  for (const p of positions) {
    if (p.updateTime < w.from) continue; // untouched in the window: no signatures to fetch
    for (const s of await rpc.signatures(p.address, w.from, w.to, 5)) if (!s.err) sigs.set(s.signature, s.blockTime);
  }
  // Only timestamps are needed for these two signals.
  const txs = [...sigs].map(([signature, timestamp]) => ({ signature, timestamp, wallet }) as unknown as NormTx);
  const signals: Record<string, Evidence> = {
    known_exchange: { hit: exchanges.has(wallet), detail: exchanges.has(wallet) ? "exchange wallet" : "not an exchange", value: 0, threshold: 0 },
    too_many_position_tx: tooManyTx(txs, w, filterCfg),
    never_sleeps: neverSleeps(txs, w, filterCfg),
  };
  return {
    wallet,
    openUsd,
    positionTx30d: txs.length,
    isBot: Object.values(signals).some((s) => s.hit),
    signals,
    positions: positions.map((p) => ({ address: p.address, custody: custodyNames[p.custody] ?? p.custody, side: p.side })),
  };
});

const kept = verdicts.filter((v) => !v.isBot).slice(0, cfg.size);
const wallets = kept.map((v) => v.wallet);
const frozen = {
  version: 2,
  kind: "jupiter-perps",
  frozenAt: new Date().toISOString(),
  rule: `owners with >= $${cfg.minOpenUsd} open on Jupiter Perps, bot filter on 30 days of position activity, top ${cfg.size} by open size`,
  hash: cohortHash(wallets),
  wallets,
  openInterest: market,
  members: kept.map((v) => ({ wallet: v.wallet, openUsd: Math.round(v.openUsd), positionTx30d: v.positionTx30d, positions: v.positions })),
  rejected: verdicts
    .filter((v) => v.isBot)
    .map((v) => ({
      wallet: v.wallet,
      openUsd: Math.round(v.openUsd),
      reason: Object.entries(v.signals).filter(([, e]) => e.hit).map(([k, e]) => `${k}: ${e.detail}`).join("; "),
    })),
};
writeFileSync(new URL("data/perps-cohort-frozen.json", ROOT), JSON.stringify(frozen, null, 1));
const active = kept.filter((v) => v.positionTx30d > 0).length;
console.log(`cohort: ${wallets.length} whales (${active} active in 30d), ${frozen.rejected.length} rejected as bots, hash ${frozen.hash.slice(0, 16)}...`);
console.log(`requests: ${rpc.requests}, time ${((Date.now() - t0) / 1000).toFixed(0)}s`);
