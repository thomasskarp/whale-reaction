// Perps version of the counting rules (decided 2026-12-02):
// A: do MORE whales raise their net long exposure than lower it? (headcount, not dollars,
//    so one big whale cannot decide the market). Liquidations are not decisions: excluded.
// B: are more than US$X of whale positions liquidated?

import type { PerpEvent } from "../perps/jupiter.ts";
import type { Window } from "../filter/signals.ts";

export interface PerpsCountInput {
  events: PerpEvent[];
  window: Window;
  cohort: Set<string>;
  /** Custodies (markets) that count, e.g. only SOL. */
  custodies: Set<string>;
  /** A whale counts as "up" or "down" only if its net change is at least this many USD. */
  minNetChangeUsd: number;
}

export interface WhaleMove {
  wallet: string;
  /** + more long exposure (or less short), - the opposite. Liquidations excluded. */
  netLongChangeUsd: number;
  direction: "up" | "down" | "flat";
  events: number;
}

export interface PerpsTotals {
  whalesUp: number;
  whalesDown: number;
  whalesFlat: number;
  netLongChangeUsd: number;
  liquidatedUsd: number;
  eventsCounted: number;
}

/** Signed contribution of one event to net long exposure. */
export function longDelta(e: PerpEvent): number {
  if (e.kind === "liquidation" || !e.side) return 0;
  const sign = (e.kind === "increase" ? 1 : -1) * (e.side === "long" ? 1 : -1);
  return sign * e.sizeUsdDelta;
}

export function countPerps(input: PerpsCountInput): { moves: WhaleMove[]; items: PerpEvent[]; totals: PerpsTotals } {
  const { window: w, cohort, custodies, minNetChangeUsd } = input;
  const seen = new Set<string>();
  const items: PerpEvent[] = [];
  for (const e of input.events) {
    if (!cohort.has(e.owner) || !custodies.has(e.custody)) continue;
    if (e.timestamp < w.from || e.timestamp >= w.to) continue;
    const key = `${e.signature}:${e.positionKey}:${e.event}`;
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(e);
  }

  const byWallet = new Map<string, { net: number; n: number }>();
  let liquidatedUsd = 0;
  for (const e of items) {
    if (e.kind === "liquidation") {
      liquidatedUsd += e.sizeUsdDelta;
      continue;
    }
    const m = byWallet.get(e.owner) ?? { net: 0, n: 0 };
    m.net += longDelta(e);
    m.n++;
    byWallet.set(e.owner, m);
  }

  const moves: WhaleMove[] = [...byWallet].map(([wallet, m]) => ({
    wallet,
    netLongChangeUsd: m.net,
    events: m.n,
    direction: m.net >= minNetChangeUsd ? "up" : m.net <= -minNetChangeUsd ? "down" : "flat",
  }));
  return {
    moves: moves.sort((a, b) => b.netLongChangeUsd - a.netLongChangeUsd),
    items: items.sort((a, b) => a.timestamp - b.timestamp),
    totals: {
      whalesUp: moves.filter((m) => m.direction === "up").length,
      whalesDown: moves.filter((m) => m.direction === "down").length,
      whalesFlat: moves.filter((m) => m.direction === "flat").length,
      netLongChangeUsd: moves.reduce((a, m) => a + m.netLongChangeUsd, 0),
      liquidatedUsd,
      eventsCounted: items.length,
    },
  };
}
