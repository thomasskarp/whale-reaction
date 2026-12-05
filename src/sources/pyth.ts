// SOL/USD prices.
// - Live markets: the Pyth SOL/USD push-feed account on Solana (PriceUpdateV2), read
//   at the news time and at the window end. Anyone can check it on-chain.
// - Past events (backtests): Pyth Benchmarks is gone (404) and Hermes needs a key
//   (401, checked 2026-12-02), so 1-minute Binance SOLUSDT closes are used and the
//   proof says so.

import type { PriceFn } from "../types.ts";

export const PYTH_SOL_USD_ACCOUNT = "7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE";
export const PYTH_SOL_USD_FEED = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
export const PYTH_RECEIVER_PROGRAM = "rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ";

export interface PythPrice {
  price: number;
  conf: number;
  publishTime: number;
}

/** Decodes a Pyth PriceUpdateV2 account and checks it is the SOL/USD feed. */
export function decodePriceUpdateV2(data: Uint8Array, feedId = PYTH_SOL_USD_FEED): PythPrice {
  const d = Buffer.from(data);
  let o = 8 + 32; // discriminator + write authority
  const level = d[o]!;
  o += level === 0 ? 2 : 1; // Partial { num_signatures } | Full
  const feed = d.subarray(o, o + 32).toString("hex");
  if (feed !== feedId) throw new Error(`unexpected Pyth feed ${feed}`);
  o += 32;
  const price = d.readBigInt64LE(o);
  const conf = d.readBigUInt64LE(o + 8);
  const expo = d.readInt32LE(o + 16);
  const publishTime = Number(d.readBigInt64LE(o + 20));
  return { price: Number(price) * 10 ** expo, conf: Number(conf) * 10 ** expo, publishTime };
}

/** 1-minute closes [unixSeconds, price] from Binance SOLUSDT (backtests only). */
export async function fetchSolPrices(from: number, to: number): Promise<Array<[number, number]>> {
  const out: Array<[number, number]> = [];
  let start = from * 1000;
  while (start < to * 1000) {
    const url = new URL("https://api.binance.com/api/v3/klines");
    url.searchParams.set("symbol", "SOLUSDT");
    url.searchParams.set("interval", "1m");
    url.searchParams.set("startTime", String(start));
    url.searchParams.set("endTime", String(to * 1000));
    url.searchParams.set("limit", "1000");
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Binance ${res.status}`);
    const rows = (await res.json()) as Array<[number, string, string, string, string]>;
    if (!rows.length) break;
    for (const r of rows) out.push([Math.floor(r[0] / 1000), Number(r[4])]);
    start = rows[rows.length - 1]![0] + 60_000;
  }
  return out;
}

export const BACKTEST_PRICE_SOURCE = "Binance SOLUSDT 1m closes (backtest only; live markets use the Pyth SOL/USD account on Solana)";

/** Price at a timestamp = last bar at or before it. */
export function priceFn(series: Array<[number, number]>): PriceFn {
  const s = [...series].sort((a, b) => a[0] - b[0]);
  return (ts) => {
    let lo = 0;
    let hi = s.length - 1;
    let best = s[0]?.[1] ?? NaN;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (s[mid]![0] <= ts) {
        best = s[mid]![1];
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return best;
  };
}

/** Average price over [from, to). */
export function averagePrice(series: Array<[number, number]>, from: number, to: number): number {
  const xs = series.filter(([t]) => t >= from && t < to).map(([, p]) => p);
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN;
}
