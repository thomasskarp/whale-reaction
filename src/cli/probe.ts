// Small sample run: fetches 30 days of history for a few candidates, runs the
// bot filter and reports activity and request counts (to estimate credits).
// Usage: HELIUS_API_KEY=... node src/cli/probe.ts [howMany=5] [offset=0]

import { loadRules, readJson } from "../config.ts";
import { evaluateWallet } from "../filter/botFilter.ts";
import type { Candidate } from "../cohort/selectCohort.ts";
import { HeliusHistory } from "../sources/helius.ts";
import { toTrade } from "../trades.ts";
import { SOL, USDC_MINT } from "../types.ts";

const howMany = Number(process.argv[2] ?? 5);
const offset = Number(process.argv[3] ?? 0);
const { rules } = loadRules();
const { candidates } = readJson<{ candidates: (Candidate & { solscanTag?: string })[] }>("data/candidates.json");
const sample = candidates.slice(offset, offset + howMany);

const helius = new HeliusHistory(process.env.HELIUS_API_KEY ?? "", { maxPages: 30 });
const now = Math.floor(Date.now() / 1000);
const w = { from: now - rules.botFilter.lookbackDays * 86_400, to: now };

for (const c of sample) {
  const before = helius.requests;
  const t0 = Date.now();
  const txs = await helius.getTransactions(c.wallet, w.from, w.to);
  const v = evaluateWallet(c.wallet, c.labels, txs, w, rules.botFilter);
  const solUsdcTrades = txs
    .map(toTrade)
    .filter((t) => t && [t.bought, t.sold].includes(SOL) && [t.bought, t.sold].includes(USDC_MINT)).length;
  const hits = Object.entries(v.signals).filter(([, e]) => e.hit).map(([k]) => k);
  console.log(
    [
      c.wallet.slice(0, 6),
      c.solscanTag,
      `${txs.length} tx/30d`,
      `${solUsdcTrades} SOL/USDC trades`,
      `${helius.requests - before} req`,
      helius.truncated.has(c.wallet) ? "TRUNCATED" : "",
      v.isBot ? `BOT ${hits.join(",")}` : "human",
      `${((Date.now() - t0) / 1000).toFixed(1)}s`,
    ].join(" | "),
  );
}
console.log(`total requests: ${helius.requests}`);
