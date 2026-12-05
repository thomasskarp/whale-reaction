// Rule 4: how the cohort's reaction is counted (version 1: SOL and USDC only).

import { SOL, USDC_MINT, WSOL_MINT, type NormTx, type PriceFn } from "../types.ts";
import { netDeltas } from "../trades.ts";
import type { Window } from "../filter/signals.ts";

export type FlowKind = "buy" | "sell" | "exchange_send";

export interface FlowItem {
  wallet: string;
  signature: string;
  timestamp: number;
  kind: FlowKind;
  /** SOL moved (positive). For a USDC exchange send it is 0. */
  sol: number;
  /** USDC moved (positive). */
  usdc: number;
  /** Value in USD at the time of the movement (Pyth price). */
  usd: number;
  /** Exchange address, for exchange sends. */
  to?: string;
}

export interface FlowTotals {
  buyUsd: number;
  sellUsd: number;
  netBuyUsd: number;
  exchangeSendUsd: number;
  txCounted: number;
}

export interface CountInput {
  txs: NormTx[];
  window: Window;
  cohort: Set<string>;
  exchanges: Set<string>;
  solPrice: PriceFn;
  minTradeUsd: number;
}

export function countFlows(input: CountInput): { items: FlowItem[]; totals: FlowTotals } {
  const { window: w, cohort, exchanges, solPrice, minTradeUsd } = input;
  const items: FlowItem[] = [];
  const seen = new Set<string>();

  for (const tx of input.txs) {
    if (!cohort.has(tx.wallet)) continue;
    if (tx.timestamp < w.from || tx.timestamp >= w.to) continue;
    const key = `${tx.wallet}:${tx.signature}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const price = solPrice(tx.timestamp);
    const d = netDeltas(tx);
    const sol = d.get(SOL) ?? 0;
    const usdc = d.get(USDC_MINT) ?? 0;

    // Trade = SOL and USDC move in opposite directions in the same tx.
    if (sol > 0 && usdc < 0) {
      const usd = sol * price;
      if (usd >= minTradeUsd) items.push(base(tx, "buy", sol, -usdc, usd));
    } else if (sol < 0 && usdc > 0) {
      const usd = -sol * price;
      if (usd >= minTradeUsd) items.push(base(tx, "sell", -sol, usdc, usd));
    }

    // Sends to known exchange addresses. Transfers between cohort wallets never count.
    for (const t of tx.transfersOut) {
      if (cohort.has(t.counterparty) || !exchanges.has(t.counterparty)) continue;
      const isSol = t.mint === SOL || t.mint === WSOL_MINT;
      const isUsdc = t.mint === USDC_MINT;
      if (!isSol && !isUsdc) continue;
      const usd = isSol ? t.amount * price : t.amount;
      if (usd < minTradeUsd) continue;
      items.push({
        ...base(tx, "exchange_send", isSol ? t.amount : 0, isUsdc ? t.amount : 0, usd),
        to: t.counterparty,
      });
    }
  }

  const sum = (k: FlowKind) => items.filter((i) => i.kind === k).reduce((a, i) => a + i.usd, 0);
  const buyUsd = sum("buy");
  const sellUsd = sum("sell");
  return {
    items,
    totals: {
      buyUsd,
      sellUsd,
      netBuyUsd: buyUsd - sellUsd,
      exchangeSendUsd: sum("exchange_send"),
      txCounted: new Set(items.map((i) => i.signature)).size,
    },
  };
}

function base(tx: NormTx, kind: FlowKind, sol: number, usdc: number, usd: number): FlowItem {
  return { wallet: tx.wallet, signature: tx.signature, timestamp: tx.timestamp, kind, sol, usdc, usd };
}
