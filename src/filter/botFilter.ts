import type { Evidence, NormTx } from "../types.ts";
import {
  circularSwaps,
  knownLabel,
  neverSleeps,
  priorityTips,
  quickRoundTrips,
  shortHolds,
  tooManyTx,
  type BotFilterConfig,
  type Window,
} from "./signals.ts";

export interface BotVerdict {
  wallet: string;
  isBot: boolean;
  signals: Record<string, Evidence>;
}

/** Runs the 7 signals. Any single hit drops the wallet. */
export function evaluateWallet(
  wallet: string,
  labels: string[],
  txs: NormTx[],
  w: Window,
  cfg: BotFilterConfig,
): BotVerdict {
  const own = txs.filter((t) => t.wallet === wallet);
  const signals: Record<string, Evidence> = {
    "1_known_label": knownLabel(labels, cfg),
    "2_too_many_tx": tooManyTx(own, w, cfg),
    "3_quick_round_trips": quickRoundTrips(own, cfg),
    "4_circular_swaps": circularSwaps(own, cfg),
    "5_priority_tips": priorityTips(own, cfg),
    "6_never_sleeps": neverSleeps(own, w, cfg),
    "7_short_holds": shortHolds(own, w, cfg),
  };
  return { wallet, isBot: Object.values(signals).some((s) => s.hit), signals };
}
