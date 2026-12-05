// History source: Helius Enhanced Transactions, fetched by address for a past
// window (the backtest on a past news event runs on history; webhooks come later).
//
// Endpoint and field names checked against the live API on 2026-12-02.
// Pagination over long histories is still untested.

import type { NormTx, Transfer } from "../types.ts";

export interface HistorySource {
  /** All transactions of `wallet` with timestamp in [from, to), oldest first. */
  getTransactions(wallet: string, from: number, to: number): Promise<NormTx[]>;
}

// Subset of the Helius enhanced transaction shape that we use.
export interface HeliusTx {
  signature: string;
  timestamp: number;
  slot: number;
  fee: number;
  feePayer: string;
  type?: string;
  /** Set when the transaction failed on-chain: failed transactions move nothing and are skipped. */
  transactionError?: unknown;
  nativeTransfers?: Array<{ fromUserAccount: string; toUserAccount: string; amount: number }>;
  tokenTransfers?: Array<{ fromUserAccount: string; toUserAccount: string; mint: string; tokenAmount: number }>;
  accountData?: Array<{
    account: string;
    nativeBalanceChange: number;
    tokenBalanceChanges?: Array<{
      userAccount: string;
      mint: string;
      rawTokenAmount: { tokenAmount: string; decimals: number };
    }>;
  }>;
}

const LAMPORTS = 1_000_000_000;

/** Converts one Helius transaction to the point of view of `wallet`. */
export function normalizeHeliusTx(tx: HeliusTx, wallet: string): NormTx {
  let solDelta = 0;
  const tokens = new Map<string, number>();
  for (const a of tx.accountData ?? []) {
    if (a.account === wallet) solDelta += a.nativeBalanceChange / LAMPORTS;
    for (const t of a.tokenBalanceChanges ?? []) {
      if (t.userAccount !== wallet) continue;
      const v = Number(t.rawTokenAmount.tokenAmount) / 10 ** t.rawTokenAmount.decimals;
      tokens.set(t.mint, (tokens.get(t.mint) ?? 0) + v);
    }
  }
  const transfersOut: Transfer[] = [];
  const transfersIn: Transfer[] = [];
  for (const n of tx.nativeTransfers ?? []) {
    if (n.fromUserAccount === wallet && n.toUserAccount !== wallet)
      transfersOut.push({ counterparty: n.toUserAccount, mint: "SOL", amount: n.amount / LAMPORTS });
    if (n.toUserAccount === wallet && n.fromUserAccount !== wallet)
      transfersIn.push({ counterparty: n.fromUserAccount, mint: "SOL", amount: n.amount / LAMPORTS });
  }
  for (const t of tx.tokenTransfers ?? []) {
    if (t.fromUserAccount === wallet && t.toUserAccount !== wallet)
      transfersOut.push({ counterparty: t.toUserAccount, mint: t.mint, amount: t.tokenAmount });
    if (t.toUserAccount === wallet && t.fromUserAccount !== wallet)
      transfersIn.push({ counterparty: t.fromUserAccount, mint: t.mint, amount: t.tokenAmount });
  }
  return {
    signature: tx.signature,
    wallet,
    timestamp: tx.timestamp,
    slot: tx.slot,
    feeLamports: tx.feePayer === wallet ? tx.fee : 0,
    solDelta,
    tokenDeltas: [...tokens].map(([mint, amount]) => ({ mint, amount })),
    transfersOut,
    transfersIn,
  };
}

export class HeliusHistory implements HistorySource {
  private readonly apiKey: string;
  private readonly baseUrl: string;

  private readonly maxPages: number;
  /** HTTP requests made so far (to estimate credit usage). */
  requests = 0;
  /** Wallets whose history hit maxPages before reaching the start of the window. */
  readonly truncated = new Set<string>();

  constructor(apiKey: string, opts: { baseUrl?: string; maxPages?: number } = {}) {
    if (!apiKey) throw new Error("HELIUS_API_KEY is missing (inject it from Infisical, never hardcode it)");
    this.apiKey = apiKey;
    this.baseUrl = opts.baseUrl ?? "https://api-mainnet.helius-rpc.com";
    this.maxPages = opts.maxPages ?? 50;
  }

  private async fetchPage(url: URL, wallet: string): Promise<HeliusTx[]> {
    for (let attempt = 0; attempt < 5; attempt++) {
      this.requests++;
      let res: Response;
      try {
        res = await fetch(url);
      } catch {
        // Never surface the URL: it carries the API key.
        throw new Error(`Helius network error for ${wallet}`);
      }
      if (res.status === 429 || res.status >= 500) {
        await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
        continue;
      }
      if (!res.ok) throw new Error(`Helius ${res.status} for ${wallet}`);
      return (await res.json()) as HeliusTx[];
    }
    throw new Error(`Helius kept failing for ${wallet}`);
  }

  async getTransactions(wallet: string, from: number, to: number): Promise<NormTx[]> {
    const out: NormTx[] = [];
    let before: string | undefined;
    let reachedStart = false;
    for (let page = 0; page < this.maxPages; page++) {
      const url = new URL(`/v0/addresses/${wallet}/transactions`, this.baseUrl);
      url.searchParams.set("api-key", this.apiKey);
      url.searchParams.set("limit", "100");
      if (before) url.searchParams.set("before", before);
      const batch = await this.fetchPage(url, wallet);
      if (!batch.length) {
        reachedStart = true;
        break;
      }
      for (const tx of batch) {
        if (tx.transactionError) continue;
        if (tx.timestamp >= from && tx.timestamp < to) out.push(normalizeHeliusTx(tx, wallet));
      }
      const last = batch[batch.length - 1]!;
      if (last.timestamp < from) {
        reachedStart = true; // newest first: we went past the window
        break;
      }
      before = last.signature;
    }
    if (!reachedStart) this.truncated.add(wallet);
    return out.sort((a, b) => a.timestamp - b.timestamp);
  }
}
