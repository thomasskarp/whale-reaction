import { createHash } from "node:crypto";
import type { BotVerdict } from "../filter/botFilter.ts";

export interface Candidate {
  wallet: string;
  /** null when no free source gives it: then rank by size (rankBy: balanceUsd). */
  pnl90dUsd: number | null;
  balanceUsd: number;
  labels: string[];
  /** Where the candidate came from (e.g. "gmgn", "nansen"), for transparency. */
  source: string;
}

export interface CohortConfig {
  size: number;
  minBalanceUsd: number;
  excludedLabelCategories: string[];
  /** What "top" means. Default pnl90dUsd. */
  rankBy?: "pnl90dUsd" | "balanceUsd";
}

export interface Rejection {
  wallet: string;
  reason: string;
}

export interface FrozenCohort {
  wallets: string[];
  /** sha256 of the sorted wallet list: published before a market opens. */
  hash: string;
  frozenAt: string;
  rejected: Rejection[];
}

export function selectCohort(
  candidates: Candidate[],
  verdicts: Map<string, BotVerdict>,
  cfg: CohortConfig,
  frozenAt: Date,
): FrozenCohort {
  const rejected: Rejection[] = [];
  const kept: Candidate[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (seen.has(c.wallet)) continue;
    seen.add(c.wallet);
    const excluded = c.labels.filter((l) => cfg.excludedLabelCategories.includes(l));
    if (excluded.length) {
      rejected.push({ wallet: c.wallet, reason: `excluded entity: ${excluded.join(", ")}` });
      continue;
    }
    if (c.balanceUsd < cfg.minBalanceUsd) {
      rejected.push({ wallet: c.wallet, reason: `balance ${c.balanceUsd} < ${cfg.minBalanceUsd}` });
      continue;
    }
    const v = verdicts.get(c.wallet);
    if (!v) {
      rejected.push({ wallet: c.wallet, reason: "bot filter not run" });
      continue;
    }
    if (v.isBot) {
      const why = Object.entries(v.signals)
        .filter(([, e]) => e.hit)
        .map(([k, e]) => `${k}: ${e.detail}`);
      rejected.push({ wallet: c.wallet, reason: `bot: ${why.join("; ")}` });
      continue;
    }
    kept.push(c);
  }
  const key = cfg.rankBy ?? "pnl90dUsd";
  kept.sort((a, b) => (b[key] ?? -Infinity) - (a[key] ?? -Infinity));
  const wallets = kept.slice(0, cfg.size).map((c) => c.wallet);
  return { wallets, hash: cohortHash(wallets), frozenAt: frozenAt.toISOString(), rejected };
}

export function cohortHash(wallets: string[]): string {
  return createHash("sha256").update([...wallets].sort().join("\n")).digest("hex");
}
