import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Connection, PublicKey, type ParsedTransactionWithMeta } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import { DEVNET } from "../lib/pmamm/burner";
import { getAllMarketEntries } from "../lib/dataLoader";

/** One bet read back from devnet: who, which side, how much, when. */
export interface RecentTrade {
  signature: string;
  wallet: string;
  eventId: string;
  eventTitle: string;
  marketKey: string;
  side: "yes" | "no";
  action: "buy" | "sell";
  usdc: number;
  shares: number;
  blockTime: number;
}

const POLL_MS = 60_000;
const PER_MARKET = 12;
const MAX_ROWS = 15;

type TokenBalances = NonNullable<NonNullable<ParsedTransactionWithMeta["meta"]>["preTokenBalances"]>;

/** Change in a token balance for one owner and mint inside a transaction. */
function tokenDelta(tx: ParsedTransactionWithMeta, owner: string, mint: string): number {
  const sum = (list: TokenBalances | null | undefined) =>
    (list ?? [])
      .filter((b) => b.owner === owner && b.mint === mint)
      .reduce((a, b) => a + Number(b.uiTokenAmount.uiAmount ?? 0), 0);
  return sum(tx.meta?.postTokenBalances) - sum(tx.meta?.preTokenBalances);
}

type Entry = ReturnType<typeof getAllMarketEntries>[number];

/** A bet moves mUSDC one way and exactly one outcome token the other way. */
function toTrade(
  tx: ParsedTransactionWithMeta,
  signature: string,
  entry: Entry,
  usdcMint: string,
  yesMint: string,
  noMint: string,
): RecentTrade | null {
  if (!tx.meta) return null;
  const signer = tx.transaction.message.accountKeys.find((k) => k.signer)?.pubkey.toBase58();
  if (!signer) return null;
  const usdc = tokenDelta(tx, signer, usdcMint);
  const yes = tokenDelta(tx, signer, yesMint);
  const no = tokenDelta(tx, signer, noMint);
  let side: "yes" | "no" | null = null;
  let shares = 0;
  if (Math.abs(yes) > 1e-9 && Math.abs(no) < 1e-9) [side, shares] = ["yes", yes];
  else if (Math.abs(no) > 1e-9 && Math.abs(yes) < 1e-9) [side, shares] = ["no", no];
  if (!side || Math.abs(usdc) < 1e-9 || Math.sign(usdc) === Math.sign(shares)) return null;
  return {
    signature,
    wallet: signer,
    eventId: entry.eventId,
    eventTitle: entry.bundle.news.title,
    marketKey: entry.marketKey,
    side,
    action: shares > 0 ? "buy" : "sell",
    usdc: Math.abs(usdc),
    shares: Math.abs(shares),
    blockTime: tx.blockTime ?? 0,
  };
}

/**
 * Reads the latest swaps on every visible market straight from devnet: the
 * signatures touching each market account, then the token balance changes of
 * the signer (mUSDC out + YES/NO in = a bet). No indexer, no backend.
 */
export function useRecentTrades(connection: Connection) {
  const entries = useMemo(() => getAllMarketEntries().filter((e) => e.marketKey === "W"), []);
  const readClient = useMemo(
    () => PmAmmClient.readOnly(connection, DEVNET.programId, DEVNET.usdcMint),
    [connection],
  );
  const [trades, setTrades] = useState<RecentTrade[]>([]);
  const [loading, setLoading] = useState(true);

  // Parsed results by signature (null = not a bet). Survives polls, so each tick
  // only fetches transactions it has not seen; the public RPC rejects bursts.
  const cache = useRef(new Map<string, RecentTrade | null>());
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const usdcMint = DEVNET.usdcMint.toBase58();
      for (const entry of entries) {
        const market = new PublicKey(entry.config.market);
        const yesMint = readClient.yesMint(market).toBase58();
        const noMint = readClient.noMint(market).toBase58();
        let sigs;
        try {
          sigs = await connection.getSignaturesForAddress(market, { limit: PER_MARKET });
        } catch (e) {
          console.warn("recent trades:", e);
          continue;
        }
        for (const s of sigs) {
          if (s.err || cache.current.has(s.signature)) continue;
          let tx: ParsedTransactionWithMeta | null = null;
          try {
            tx = await connection.getParsedTransaction(s.signature, { maxSupportedTransactionVersion: 0 });
          } catch {
            break; // rate-limited: try the rest on the next tick
          }
          await new Promise((r) => setTimeout(r, 120));
          cache.current.set(s.signature, tx ? toTrade(tx, s.signature, entry, usdcMint, yesMint, noMint) : null);
        }
        publish();
      }
    } finally {
      busy.current = false;
      setLoading(false);
    }

    function publish() {
      const all = [...cache.current.values()].filter((t): t is RecentTrade => t !== null);
      all.sort((a, b) => b.blockTime - a.blockTime);
      setTrades(all.slice(0, MAX_ROWS));
    }
  }, [connection, entries, readClient]);

  useEffect(() => {
    const first = window.setTimeout(() => void refresh(), 2500); // let the market prices load first
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [refresh]);

  return { trades, loading, refresh };
}
