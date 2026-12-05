// Rule 5: resolve markets A, B and C and build the proof bundle that anyone
// can check transaction by transaction on a block explorer.

import { createHash } from "node:crypto";
import type { FlowItem, FlowTotals } from "../count/countFlows.ts";
import type { Window } from "../filter/signals.ts";

export interface NewsEvent {
  id: string;
  title: string;
  /** ISO timestamp of the announcement (UTC). */
  at: string;
}

export interface MarketParams {
  exchangeInflowThresholdUsd: number;
}

export interface PriceCheck {
  /** SOL price at the announcement. */
  atNews: number;
  /** Average SOL price over the last minutes of the window. */
  windowEndAverage: number;
  /** Where the prices came from. */
  source?: string;
}

export type Outcome = "YES" | "NO";

export interface ProofBundle {
  event: NewsEvent;
  window: { from: string; to: string };
  cohortHash: string;
  cohortSize: number;
  rulesHash: string;
  totals: FlowTotals;
  price: PriceCheck;
  outcomes: {
    A_net_buy: Outcome;
    B_exchange_flight: Outcome;
    C_price_up: Outcome;
  };
  items: Array<FlowItem & { explorer: string }>;
  generatedAt: string;
}

export function resolveMarkets(args: {
  event: NewsEvent;
  window: Window;
  cohortHash: string;
  cohortSize: number;
  rulesJson: string;
  items: FlowItem[];
  totals: FlowTotals;
  price: PriceCheck;
  params: MarketParams;
  now: Date;
}): ProofBundle {
  const { totals, price, params } = args;
  return {
    event: args.event,
    window: { from: iso(args.window.from), to: iso(args.window.to) },
    cohortHash: args.cohortHash,
    cohortSize: args.cohortSize,
    rulesHash: createHash("sha256").update(args.rulesJson).digest("hex"),
    totals,
    price,
    outcomes: {
      A_net_buy: totals.netBuyUsd > 0 ? "YES" : "NO",
      B_exchange_flight: totals.exchangeSendUsd > params.exchangeInflowThresholdUsd ? "YES" : "NO",
      C_price_up: price.windowEndAverage > price.atNews ? "YES" : "NO",
    },
    items: [...args.items]
      .sort((a, b) => a.timestamp - b.timestamp || a.signature.localeCompare(b.signature))
      .map((i) => ({ ...i, explorer: `https://solscan.io/tx/${i.signature}` })),
    generatedAt: args.now.toISOString(),
  };
}

function iso(unix: number): string {
  return new Date(unix * 1000).toISOString();
}
