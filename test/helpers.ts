// Synthetic fixtures. Addresses are obviously fake on purpose.
import { USDC_MINT, WSOL_MINT, type NormTx } from "../src/types.ts";
import type { BotFilterConfig } from "../src/filter/signals.ts";

export const WHALE = "FAKE_WHALE_A";
export const WHALE_B = "FAKE_WHALE_B";
export const OUTSIDER = "FAKE_OUTSIDER";
export const EXCHANGE = "FAKE_EXCHANGE_HOT_WALLET";
export const MEME = "FAKE_MEME_MINT";

export const DAY = 86_400;
export const HOUR = 3_600;
export const T0 = 1_790_000_000 - (1_790_000_000 % DAY); // a UTC midnight

let n = 0;
export function tx(p: Partial<NormTx> & { timestamp: number }): NormTx {
  n++;
  return {
    signature: p.signature ?? `FAKE_SIG_${n}`,
    wallet: p.wallet ?? WHALE,
    slot: p.slot ?? n,
    feeLamports: p.feeLamports ?? 0,
    solDelta: p.solDelta ?? 0,
    tokenDeltas: p.tokenDeltas ?? [],
    transfersOut: p.transfersOut ?? [],
    transfersIn: p.transfersIn ?? [],
    ...p,
  };
}

/** Buy `sol` SOL paying `usdc` USDC. */
export function buySol(timestamp: number, sol: number, usdc: number, wallet = WHALE): NormTx {
  return tx({ timestamp, wallet, solDelta: sol, tokenDeltas: [{ mint: USDC_MINT, amount: -usdc }] });
}

/** Sell `sol` SOL for `usdc` USDC. */
export function sellSol(timestamp: number, sol: number, usdc: number, wallet = WHALE): NormTx {
  return tx({ timestamp, wallet, solDelta: -sol, tokenDeltas: [{ mint: USDC_MINT, amount: usdc }] });
}

export function wrap(timestamp: number, sol: number): NormTx {
  return tx({ timestamp, solDelta: -sol, tokenDeltas: [{ mint: WSOL_MINT, amount: sol }] });
}

export const CFG: BotFilterConfig = {
  lookbackDays: 30,
  labelCategories: ["market_maker", "arbitrage", "bot", "mev"],
  maxTxPerDay: 200,
  roundTrip: { withinSeconds: 600, maxShare: 0.5 },
  circularSwap: { maxShare: 0.1 },
  priorityTips: { maxShare: 0.9 },
  neverSleeps: { minIdleHours: 6, maxAwakeDaysShare: 0.8 },
  medianHoldHours: 24,
};

export const WINDOW_30D = { from: T0, to: T0 + 30 * DAY };
