// Resolution of the perps markets + proof bundle (every counted event links to Solscan).

import { createHash } from "node:crypto";
import type { PerpEvent } from "../perps/jupiter.ts";
import type { PerpsTotals, WhaleMove } from "../count/perpsReaction.ts";
import type { Window } from "../filter/signals.ts";
import type { NewsEvent, Outcome, PriceCheck } from "./resolve.ts";

export interface PerpsProof {
  event: NewsEvent;
  window: { from: string; to: string };
  cohortHash: string;
  cohortSize: number;
  rulesHash: string;
  markets: string[];
  totals: PerpsTotals;
  price: PriceCheck;
  outcomes: {
    A_more_whales_long: Outcome;
    B_more_liquidations_than_day_before: Outcome;
    C_price_up: Outcome;
    /** The product market from 2026-12-04: YES = A "whales buy SOL", NO = B "whales sell SOL". */
    W_whales_buy: Outcome;
  };
  moves: WhaleMove[];
  items: Array<PerpEvent & { explorer: string }>;
  generatedAt: string;
}

/**
 * "Whales buy" (YES) vs "whales sell" (NO), counted in whales, not dollars:
 * buy = more net long exposure (open/raise a long or close a short), sell = the opposite.
 * Tie in whales: the summed net long change in USD of every whale that moved decides
 * (> 0 buy, otherwise sell). If no whale moved at all, the answer is "sell" (B).
 */
export function whalesBuy(t: Pick<PerpsTotals, "whalesUp" | "whalesDown" | "netLongChangeUsd">): Outcome {
  if (t.whalesUp !== t.whalesDown) return t.whalesUp > t.whalesDown ? "YES" : "NO";
  return t.netLongChangeUsd > 0 ? "YES" : "NO";
}

export function resolvePerps(args: {
  event: NewsEvent;
  window: Window;
  cohortHash: string;
  cohortSize: number;
  rulesJson: string;
  markets: string[];
  moves: WhaleMove[];
  items: PerpEvent[];
  totals: PerpsTotals;
  price: PriceCheck;
  /** B is YES when whale liquidations beat the 24h before the news. */
  baselineLiquidatedUsd: number;
  now: Date;
}): PerpsProof {
  const { totals, price } = args;
  const iso = (u: number) => new Date(u * 1000).toISOString();
  return {
    event: args.event,
    window: { from: iso(args.window.from), to: iso(args.window.to) },
    cohortHash: args.cohortHash,
    cohortSize: args.cohortSize,
    rulesHash: createHash("sha256").update(args.rulesJson).digest("hex"),
    markets: args.markets,
    totals,
    price,
    outcomes: {
      A_more_whales_long: totals.whalesUp > totals.whalesDown ? "YES" : "NO",
      B_more_liquidations_than_day_before: totals.liquidatedUsd > args.baselineLiquidatedUsd ? "YES" : "NO",
      C_price_up: price.windowEndAverage > price.atNews ? "YES" : "NO",
      W_whales_buy: whalesBuy(totals),
    },
    moves: args.moves,
    items: args.items.map((e) => ({ ...e, explorer: `https://solscan.io/tx/${e.signature}` })),
    generatedAt: args.now.toISOString(),
  };
}
