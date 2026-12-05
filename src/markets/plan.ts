// Pure helpers: which markets to open for a news event, and how to resolve them.

import type { Outcome } from "../resolve/resolve.ts";

export type MarketKey = "A" | "B" | "C" | "W";

export interface MarketSpec {
  key: MarketKey;
  /** On-chain name, 1..64 bytes. */
  name: string;
  /** Unix seconds: trading stops here (1 minute before the news). */
  endTs: number;
  /** Which proof outcome resolves it. */
  outcome: "A_more_whales_long" | "B_more_liquidations_than_day_before" | "C_price_up" | "W_whales_buy";
}

const SHORT: Record<string, string> = { fomc: "Fed", nfp: "Jobs", cpi: "CPI", imp: "Imp" }; // names max 64 bytes: keep labels <= 4 chars

/** Short label like "Fed 12/09" from an event id like "fomc-2026-12-09". */
export function eventLabel(eventId: string): string {
  const [kind, , m, d] = eventId.split("-");
  return `${SHORT[kind ?? ""] ?? kind} ${m}/${d}`;
}

export function marketSpecs(eventId: string, newsAtIso: string, closeBeforeSecs = 60): MarketSpec[] {
  const endTs = Math.floor(Date.parse(newsAtIso) / 1000) - closeBeforeSecs;
  const l = eventLabel(eventId);
  // One market per news from 2026-12-04 (decided by Gaston): A "whales buy SOL" (YES) vs
  // B "whales sell SOL" (NO). Answered from on-chain whale activity alone, no price oracle.
  // Markets A/B/C opened before that day stay in data/markets.json and are still resolved.
  const specs: MarketSpec[] = [
    { key: "W", name: `WhaleReact ${l}: whales buy SOL? YES=A buy, NO=B sell`, endTs, outcome: "W_whales_buy" },
  ];
  for (const s of specs) {
    const bytes = Buffer.byteLength(s.name, "utf8");
    if (bytes < 1 || bytes > 64) throw new Error(`market name is ${bytes} bytes (max 64): ${s.name}`);
  }
  return specs;
}

export function sideFor(outcome: Outcome): "yes" | "no" {
  return outcome === "YES" ? "yes" : "no";
}

/** pm-AMM markets must last at least 300 s. */
export function durationUntil(endTs: number, now: number): number {
  const d = endTs - now;
  if (d < 360) throw new Error(`too late: the market would last ${d}s (minimum 300s on-chain, 360s with clock margin)`);
  return d;
}
