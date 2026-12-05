// The 7 bot signals of Rule 1. Each one is a pure function over a wallet's
// normalized transactions in the lookback window and returns its evidence,
// so the reason a wallet was dropped can be published with the cohort.

import type { Evidence, NormTx } from "../types.ts";
import { toTrade, type Trade } from "../trades.ts";

export interface BotFilterConfig {
  lookbackDays: number;
  labelCategories: string[];
  maxTxPerDay: number;
  roundTrip: { withinSeconds: number; maxShare: number };
  circularSwap: { maxShare: number };
  priorityTips: { maxShare: number };
  neverSleeps: { minIdleHours: number; maxAwakeDaysShare: number };
  medianHoldHours: number;
}

export interface Window {
  /** Unix seconds, inclusive. */
  from: number;
  /** Unix seconds, exclusive. */
  to: number;
}

const DAY = 86_400;
const HOUR = 3_600;

function tradesOf(txs: NormTx[]): Trade[] {
  return txs
    .map(toTrade)
    .filter((t): t is Trade => t !== null)
    .sort((a, b) => a.timestamp - b.timestamp);
}

/** 1. Known label: market maker, arbitrage fund, bot or MEV. */
export function knownLabel(labels: string[], cfg: BotFilterConfig): Evidence {
  const bad = labels.filter((l) => cfg.labelCategories.includes(l));
  return {
    hit: bad.length > 0,
    detail: bad.length ? `labeled ${bad.join(", ")}` : "no bot label",
    value: bad.length,
    threshold: 0,
  };
}

/** 2. Too many transactions: average per day above the limit. */
export function tooManyTx(txs: NormTx[], w: Window, cfg: BotFilterConfig): Evidence {
  const days = Math.max(1, (w.to - w.from) / DAY);
  const perDay = txs.length / days;
  return {
    hit: perDay > cfg.maxTxPerDay,
    detail: `${perDay.toFixed(1)} tx/day`,
    value: perDay,
    threshold: cfg.maxTxPerDay,
  };
}

/**
 * 3. Quick round trips: share of trades that are undone (the opposite trade
 * on the same pair) within the configured seconds.
 */
export function quickRoundTrips(txs: NormTx[], cfg: BotFilterConfig): Evidence {
  const trades = tradesOf(txs);
  const undone = new Set<number>();
  for (let i = 0; i < trades.length; i++) {
    if (undone.has(i)) continue;
    const a = trades[i]!;
    for (let j = i + 1; j < trades.length; j++) {
      const b = trades[j]!;
      if (b.timestamp - a.timestamp > cfg.roundTrip.withinSeconds) break;
      if (!undone.has(j) && b.bought === a.sold && b.sold === a.bought) {
        undone.add(i);
        undone.add(j);
        break;
      }
    }
  }
  const share = trades.length ? undone.size / trades.length : 0;
  return {
    hit: share > cfg.roundTrip.maxShare,
    detail: `${undone.size}/${trades.length} trades undone within ${cfg.roundTrip.withinSeconds}s`,
    value: share,
    threshold: cfg.roundTrip.maxShare,
  };
}

/** 4. Circular swaps: route starts and ends in the same asset in one tx. */
export function circularSwaps(txs: NormTx[], cfg: BotFilterConfig): Evidence {
  const swaps = txs.filter((t) => t.swapRoute && t.swapRoute.length >= 2);
  const circular = swaps.filter((t) => {
    const r = t.swapRoute!;
    return r.length >= 3 && r[0] === r[r.length - 1];
  });
  const share = swaps.length ? circular.length / swaps.length : 0;
  return {
    hit: share > cfg.circularSwap.maxShare,
    detail: `${circular.length}/${swaps.length} swaps are circular`,
    value: share,
    threshold: cfg.circularSwap.maxShare,
  };
}

/**
 * 5. MEV pattern, approximated by paying priority fees or Jito tips on almost
 * every transaction. (Same-block sandwich detection needs block context and is
 * left for a later version.)
 */
export function priorityTips(txs: NormTx[], cfg: BotFilterConfig): Evidence {
  const tipped = txs.filter((t) => (t.tipLamports ?? 0) > 0).length;
  const share = txs.length ? tipped / txs.length : 0;
  return {
    hit: share > cfg.priorityTips.maxShare,
    detail: `${tipped}/${txs.length} tx paid tips`,
    value: share,
    threshold: cfg.priorityTips.maxShare,
  };
}

/**
 * 6. Never sleeps. For each UTC day of the window, take the longest idle
 * stretch that overlaps that day. A day is "awake" when that stretch is
 * shorter than minIdleHours. Hit when the share of awake days is too high.
 */
export function neverSleeps(txs: NormTx[], w: Window, cfg: BotFilterConfig): Evidence {
  const ts = txs.map((t) => t.timestamp).filter((t) => t >= w.from && t < w.to).sort((a, b) => a - b);
  const points = [w.from, ...ts, w.to];
  const idle: Array<[number, number]> = [];
  for (let i = 0; i + 1 < points.length; i++) idle.push([points[i]!, points[i + 1]!]);

  const firstDay = Math.floor(w.from / DAY) * DAY;
  let days = 0;
  let awake = 0;
  for (let d = firstDay; d < w.to; d += DAY) {
    const start = Math.max(d, w.from);
    const end = Math.min(d + DAY, w.to);
    if (end - start < DAY) continue; // only whole days count
    days++;
    let longest = 0;
    for (const [a, b] of idle) {
      const overlap = Math.min(b, end) - Math.max(a, start);
      if (overlap > longest) longest = overlap;
    }
    if (longest < cfg.neverSleeps.minIdleHours * HOUR) awake++;
  }
  const share = days ? awake / days : 0;
  return {
    hit: share > cfg.neverSleeps.maxAwakeDaysShare,
    detail: `${awake}/${days} days without a ${cfg.neverSleeps.minIdleHours}h pause`,
    value: share,
    threshold: cfg.neverSleeps.maxAwakeDaysShare,
  };
}

/**
 * 7. Does not hold positions: median time between buying an asset and the
 * next sale of that asset. Buys never sold count as held until the window end.
 */
export function shortHolds(txs: NormTx[], w: Window, cfg: BotFilterConfig): Evidence {
  const trades = tradesOf(txs);
  const holds: number[] = [];
  const used = new Set<number>();
  for (let i = 0; i < trades.length; i++) {
    const buy = trades[i]!;
    let sellAt = w.to;
    for (let j = i + 1; j < trades.length; j++) {
      if (!used.has(j) && trades[j]!.sold === buy.bought) {
        used.add(j);
        sellAt = trades[j]!.timestamp;
        break;
      }
    }
    holds.push(sellAt - buy.timestamp);
  }
  const med = median(holds) / HOUR;
  return {
    hit: holds.length > 0 && med < cfg.medianHoldHours,
    detail: holds.length ? `median hold ${med.toFixed(1)}h over ${holds.length} buys` : "no trades",
    value: med,
    threshold: cfg.medianHoldHours,
  };
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
}
