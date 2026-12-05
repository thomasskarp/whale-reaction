// Shared types. Everything downstream works on NormTx, so any data source
// (Helius history, webhooks, a fixture) only has to produce this shape.

export const SOL = "SOL"; // native SOL
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

export interface TokenDelta {
  mint: string;
  /** Signed UI amount for the wallet (positive = received). */
  amount: number;
}

export interface Transfer {
  /** Counterparty address. */
  counterparty: string;
  /** SOL for native SOL, otherwise the token mint. */
  mint: string;
  /** Positive UI amount. */
  amount: number;
}

/** One transaction seen from the point of view of one wallet. */
export interface NormTx {
  signature: string;
  wallet: string;
  /** Unix seconds. */
  timestamp: number;
  slot: number;
  /** Fee paid by this wallet, in lamports (0 if someone else paid). */
  feeLamports: number;
  /** Native SOL balance change in SOL, fee included. */
  solDelta: number;
  /** Token balance changes, wSOL included. */
  tokenDeltas: TokenDelta[];
  transfersOut: Transfer[];
  transfersIn: Transfer[];
  /** Priority fee + Jito tip paid, in lamports, when known. */
  tipLamports?: number;
  /** Ordered mints of the swap route, when the source decodes it. */
  swapRoute?: string[];
}

export interface Evidence {
  hit: boolean;
  /** Human-readable reason, published with the cohort. */
  detail: string;
  value: number;
  threshold: number;
}

export type PriceFn = (timestamp: number) => number;
