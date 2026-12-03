import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Connection, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { PmAmmClient, type MarketAccount } from "@pm-amm/sdk";
import { DEVNET } from "../lib/pmamm/burner";
import { fetchMarkets, marketState, type MarketState } from "../lib/pmamm/pm-amm-helpers";
import { getAllMarketEntries } from "../lib/dataLoader";

export interface LiveMarketSnapshot {
  account: MarketAccount;
  state: MarketState;
}

export interface UserPositionBalance {
  yesBalance: number;
  noBalance: number;
}

const POLL_INTERVAL_MS = 20_000;

export function useMarketsLive(
  connection: Connection,
  userPublicKey: PublicKey | null,
) {
  const entries = useMemo(() => getAllMarketEntries(), []);
  const pdas = useMemo(
    () => entries.map((e) => new PublicKey(e.config.market)),
    [entries],
  );

  const readClient = useMemo(
    () => PmAmmClient.readOnly(connection, DEVNET.programId, DEVNET.usdcMint),
    [connection],
  );

  const [snapshots, setSnapshots] = useState<Record<string, LiveMarketSnapshot>>({});
  const [positions, setPositions] = useState<Record<string, UserPositionBalance>>({});
  const [loading, setLoading] = useState(true);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [rpcError, setRpcError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const refresh = useCallback(async () => {
    if (inFlightRef.current || pdas.length === 0) {
      setLoading(false);
      return;
    }
    inFlightRef.current = true;
    try {
      const accounts = await fetchMarkets(readClient, pdas);
      const nowSecs = Math.floor(Date.now() / 1000);
      const nextSnapshots: Record<string, LiveMarketSnapshot> = {};

      for (let i = 0; i < entries.length; i++) {
        const acct = accounts[i];
        if (acct) {
          nextSnapshots[entries[i].config.market] = {
            account: acct,
            state: marketState(acct, nowSecs),
          };
        }
      }
      setSnapshots(nextSnapshots);

      if (userPublicKey) {
        const ataKeys: PublicKey[] = [];
        for (const entry of entries) {
          const marketPk = new PublicKey(entry.config.market);
          const yesMint = readClient.yesMint(marketPk);
          const noMint = readClient.noMint(marketPk);
          ataKeys.push(getAssociatedTokenAddressSync(yesMint, userPublicKey));
          ataKeys.push(getAssociatedTokenAddressSync(noMint, userPublicKey));
        }

        const parsed = await connection.getMultipleParsedAccounts(ataKeys);
        const nextPositions: Record<string, UserPositionBalance> = {};
        for (let i = 0; i < entries.length; i++) {
          const yesInfo = parsed.value[i * 2];
          const noInfo = parsed.value[i * 2 + 1];

          const readUi = (acc: typeof yesInfo): number => {
            if (!acc || !acc.data || !("parsed" in acc.data)) return 0;
            const info = acc.data.parsed as {
              info?: { tokenAmount?: { uiAmount?: number | null } };
            };
            return Number(info?.info?.tokenAmount?.uiAmount ?? 0);
          };

          nextPositions[entries[i].config.market] = {
            yesBalance: readUi(yesInfo),
            noBalance: readUi(noInfo),
          };
        }
        setPositions(nextPositions);
      } else {
        setPositions({});
      }

      setLastUpdatedAt(Date.now());
      setRpcError(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setRpcError(
        msg.includes("429")
          ? "Devnet RPC rate-limited (429) — showing cached/static data"
          : `Devnet RPC unreachable (${msg.slice(0, 80)})`,
      );
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }, [connection, entries, pdas, readClient, userPublicKey]);

  useEffect(() => {
    void refresh();

    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    }, POLL_INTERVAL_MS);

    const onVis = () => {
      if (document.visibilityState === "visible") {
        void refresh();
      }
    };
    document.addEventListener("visibilitychange", onVis);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [refresh]);

  return {
    snapshots,
    positions,
    loading,
    lastUpdatedAt,
    rpcError,
    refresh,
  };
}
