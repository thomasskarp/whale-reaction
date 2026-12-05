// Solana JSON-RPC through Helius, with retries and a small concurrency limit.
// The URL carries the API key, so it is never put in an error message.

import { b58encode } from "./base58.ts";
import { POSITION_DISCRIMINATOR, PERPS_PROGRAM, decodePosition, type Position, type RpcTx } from "./jupiter.ts";

export class SolanaRpc {
  private readonly url: string;
  requests = 0;

  constructor(apiKey: string) {
    if (!apiKey) throw new Error("HELIUS_API_KEY is missing (inject it from Infisical, never hardcode it)");
    this.url = `https://mainnet.helius-rpc.com/?api-key=${apiKey}`;
  }

  async call<T>(method: string, params: unknown[]): Promise<T> {
    for (let attempt = 0; attempt < 6; attempt++) {
      this.requests++;
      let res: Response;
      try {
        res = await fetch(this.url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        });
      } catch {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      if (res.status === 429 || res.status >= 500) {
        await sleep(500 * 2 ** attempt);
        continue;
      }
      const j = (await res.json()) as { result?: T; error?: { message?: string } };
      if (j.error) throw new Error(`${method}: ${j.error.message ?? "rpc error"}`);
      return j.result as T;
    }
    throw new Error(`${method}: kept failing`);
  }

  /** Every Jupiter Perps position account, optionally only one owner's. */
  async positions(owner?: string): Promise<Position[]> {
    const filters: unknown[] = [{ memcmp: { offset: 0, bytes: b58encode(POSITION_DISCRIMINATOR) } }];
    if (owner) filters.push({ memcmp: { offset: 8, bytes: owner } });
    const accs = await this.call<Array<{ pubkey: string; account: { data: [string, string] } }>>("getProgramAccounts", [
      PERPS_PROGRAM,
      { encoding: "base64", filters },
    ]);
    return accs.map((a) => decodePosition(a.pubkey, Buffer.from(a.account.data[0], "base64")));
  }

  /** Signatures touching `address` with blockTime in [from, to), newest first. */
  async signatures(address: string, from: number, to: number, maxPages = 20): Promise<Array<{ signature: string; blockTime: number; err: unknown }>> {
    const out: Array<{ signature: string; blockTime: number; err: unknown }> = [];
    let before: string | undefined;
    for (let page = 0; page < maxPages; page++) {
      const batch = await this.call<Array<{ signature: string; blockTime: number | null; err: unknown }>>(
        "getSignaturesForAddress",
        [address, { limit: 1000, ...(before ? { before } : {}) }],
      );
      if (!batch.length) break;
      for (const s of batch) {
        const t = s.blockTime ?? 0;
        if (t >= from && t < to) out.push({ signature: s.signature, blockTime: t, err: s.err });
      }
      const last = batch[batch.length - 1]!;
      if ((last.blockTime ?? 0) < from || batch.length < 1000) break;
      before = last.signature;
    }
    return out;
  }

  transaction(signature: string): Promise<RpcTx | null> {
    return this.call<RpcTx | null>("getTransaction", [signature, { maxSupportedTransactionVersion: 0, encoding: "json" }]);
  }
}

/** Runs `fn` over items with at most `limit` in flight. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k]!);
    }
  });
  await Promise.all(workers);
  return out;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
