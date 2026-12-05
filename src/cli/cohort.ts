// Builds and freezes the cohort: candidates -> 30-day history -> bot filter -> top N.
// Usage: HELIUS_API_KEY=... node src/cli/cohort.ts   (inject the key from Infisical)

import { mkdirSync, writeFileSync } from "node:fs";
import { loadRules, readJson, ROOT } from "../config.ts";
import { evaluateWallet, type BotVerdict } from "../filter/botFilter.ts";
import { selectCohort, type Candidate } from "../cohort/selectCohort.ts";
import { HeliusHistory } from "../sources/helius.ts";

const { rules } = loadRules();
const { candidates } = readJson<{ candidates: Candidate[] }>("data/candidates.json");
if (!candidates.length) {
  console.error("data/candidates.json is empty: add candidate wallets first.");
  process.exit(1);
}

const helius = new HeliusHistory(process.env.HELIUS_API_KEY ?? "");
const now = Math.floor(Date.now() / 1000);
const w = { from: now - rules.botFilter.lookbackDays * 86_400, to: now };

const verdicts = new Map<string, BotVerdict>();
for (const c of candidates) {
  const txs = await helius.getTransactions(c.wallet, w.from, w.to);
  verdicts.set(c.wallet, evaluateWallet(c.wallet, c.labels, txs, w, rules.botFilter));
  console.log(`${c.wallet}: ${txs.length} tx, bot=${verdicts.get(c.wallet)!.isBot}`);
}

const frozen = selectCohort(candidates, verdicts, rules.cohort, new Date());
mkdirSync(new URL("data/", ROOT), { recursive: true });
writeFileSync(new URL("data/cohort-frozen.json", ROOT), JSON.stringify({ ...frozen, verdicts: [...verdicts.values()] }, null, 2));
console.log(`cohort: ${frozen.wallets.length} wallets, ${frozen.rejected.length} rejected, hash ${frozen.hash}`);
