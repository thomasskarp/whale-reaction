import { SOL, WSOL_MINT, type NormTx } from "./types.ts";

const LAMPORTS = 1_000_000_000;
const DUST = 1e-9;

/**
 * Net balance change per asset for one transaction, with:
 * - native SOL and wSOL merged into "SOL" (wrap/unwrap is not a trade),
 * - the transaction fee added back (paying a fee is not selling SOL).
 */
export function netDeltas(tx: NormTx): Map<string, number> {
  const out = new Map<string, number>();
  const add = (mint: string, v: number) => out.set(mint, (out.get(mint) ?? 0) + v);
  add(SOL, tx.solDelta + tx.feeLamports / LAMPORTS + (tx.tipLamports ?? 0) / LAMPORTS);
  for (const d of tx.tokenDeltas) add(d.mint === WSOL_MINT ? SOL : d.mint, d.amount);
  for (const [k, v] of out) if (Math.abs(v) < DUST) out.delete(k);
  return out;
}

export interface Trade {
  signature: string;
  timestamp: number;
  bought: string;
  boughtAmount: number;
  sold: string;
  soldAmount: number;
}

/**
 * A transaction is a trade when one asset goes up and another goes down.
 * Plain transfers (only one side moves) are not trades.
 */
export function toTrade(tx: NormTx): Trade | null {
  const deltas = [...netDeltas(tx)];
  const ups = deltas.filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const downs = deltas.filter(([, v]) => v < 0).sort((a, b) => a[1] - b[1]);
  const up = ups[0];
  const down = downs[0];
  if (!up || !down) return null;
  return {
    signature: tx.signature,
    timestamp: tx.timestamp,
    bought: up[0],
    boughtAmount: up[1],
    sold: down[0],
    soldAmount: -down[1],
  };
}
