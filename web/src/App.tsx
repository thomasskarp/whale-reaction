import { useMemo, useState } from "react";
import { useBurnerWallet } from "./lib/pmamm/useBurnerWallet";
import { useMarketsLive } from "./hooks/useMarketsLive";
import { getAllMarketEntries, proofsList } from "./lib/dataLoader";
import { Navbar, type AppTab } from "./components/Navbar";
import { OceanWhaleBackdrop } from "./components/OceanWhaleBackdrop";
import { MarketsHomeView } from "./views/MarketsHomeView";
import { TradeView } from "./views/TradeView";
import { ProofsView } from "./views/ProofsView";
import { HowItWorksView } from "./views/HowItWorksView";

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>("markets");
  const [oceanEnabled, setOceanEnabled] = useState(true);
  const allEntries = useMemo(() => getAllMarketEntries(), []);
  const [selectedMarketAddr, setSelectedMarketAddr] = useState<string>(
    (allEntries.find((e) => e.config.endTs * 1000 > Date.now()) ?? allEntries[0])?.config.market ?? "",
  );
  const [selectedProofEventId, setSelectedProofEventId] = useState<string | undefined>(
    proofsList[0]?.event.id,
  );

  const burner = useBurnerWallet({ storageKey: "whale-reaction-devnet-v1" });
  const live = useMarketsLive(burner.connection, burner.publicKey);

  const nowMs = Date.now();
  const openMarketsCount = useMemo(() => {
    return allEntries.filter((entry) => {
      const snap = live.snapshots[entry.config.market];
      if (snap) return !snap.state.expired && !snap.state.resolved;
      return entry.config.endTs * 1000 > nowMs;
    }).length;
  }, [allEntries, live.snapshots, nowMs]);

  const [preferredSide, setPreferredSide] = useState<"yes" | "no" | null>(null);

  const handleSelectMarketToTrade = (marketAddress: string, side?: "yes" | "no") => {
    setSelectedMarketAddr(marketAddress);
    setPreferredSide(side ?? null);
    setActiveTab("trade");
  };

  const handleGoToProofs = (eventId?: string) => {
    if (eventId) setSelectedProofEventId(eventId);
    setActiveTab("proofs");
  };

  return (
    <>
      <OceanWhaleBackdrop enabled={oceanEnabled} />
      <div className="app-shell">
        <Navbar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        openMarketsCount={openMarketsCount}
        proofsCount={proofsList.length}
        walletPublicKey={burner.publicKey}
        walletBalances={burner.balances}
        walletStatus={burner.status}
        walletError={burner.error}
        onResetWallet={burner.reset}
      />

      <main className="main-container">
          {activeTab === "markets" && (
            <MarketsHomeView
              snapshots={live.snapshots}
              loadingLive={live.loading}
              lastUpdatedAt={live.lastUpdatedAt}
              rpcError={live.rpcError}
              onRefreshLive={() => void live.refresh()}
              connection={burner.connection}
              onSelectMarketToTrade={handleSelectMarketToTrade}
              onGoToProofs={handleGoToProofs}
              onGoToVerify={() => setActiveTab("verify")}
            />
          )}

          {activeTab === "trade" && (
            <TradeView
              selectedMarketAddr={selectedMarketAddr}
              preferredSide={preferredSide}
              onSelectMarket={setSelectedMarketAddr}
              snapshots={live.snapshots}
              positions={live.positions}
              client={burner.client}
              walletPublicKey={burner.publicKey}
              walletBalances={burner.balances}
              onRefreshWallet={burner.refresh}
              onRefreshMarkets={live.refresh}
              onGoToProofs={handleGoToProofs}
            />
          )}

          {activeTab === "proofs" && (
            <ProofsView
              selectedEventId={selectedProofEventId}
              onSelectEventId={setSelectedProofEventId}
              snapshots={live.snapshots}
              positions={live.positions}
              client={burner.client}
              onRefreshWallet={burner.refresh}
              onRefreshMarkets={live.refresh}
            />
          )}

          {activeTab === "verify" && (
            <HowItWorksView onGoToProofs={handleGoToProofs} />
          )}
      </main>

      <footer className="footer">
        Whale Reaction · Solana Devnet (pm-AMM) · Public Perps &amp; Pyth verification ·{" "}
        <button
          type="button"
          onClick={() => setOceanEnabled((v) => !v)}
          style={{
            background: "transparent",
            border: "none",
            color: "var(--accent-ocean)",
            fontSize: "12px",
            textDecoration: "underline",
            padding: 0,
          }}
        >
          Ambient Ocean: {oceanEnabled ? "On" : "Off"}
        </button>
      </footer>
    </div>
    </>
  );
}
