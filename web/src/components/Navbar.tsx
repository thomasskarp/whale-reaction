import type { PublicKey } from "@solana/web3.js";
import { ExternalLink, RotateCcw, Waves } from "lucide-react";
import type { Balances } from "../lib/pmamm/burner";
import type { BurnerStatus } from "../lib/pmamm/useBurnerWallet";
import { shortAddr, solscanAccountUrl } from "../lib/format";

export type AppTab = "markets" | "trade" | "proofs" | "verify";

interface NavbarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  openMarketsCount: number;
  proofsCount: number;
  walletPublicKey: PublicKey | null;
  walletBalances: Balances | null;
  walletStatus: BurnerStatus;
  walletError: string | null;
  onResetWallet: () => void;
}

export function Navbar({
  activeTab,
  onSelectTab,
  openMarketsCount,
  proofsCount,
  walletPublicKey,
  walletBalances,
  walletStatus,
  walletError,
  onResetWallet,
}: NavbarProps) {
  const addr = walletPublicKey?.toBase58() ?? null;

  return (
    <header className="navbar">
      <div className="navbar-inner">
        <div className="brand">
          <div className="brand-mark" aria-hidden="true">
            <Waves size={18} />
          </div>
          <div>
            <div className="brand-title">
              <span>Whale Reaction</span>
              <span className="badge-devnet" title="Solana Devnet play money — zero real value">
                DEVNET
              </span>
            </div>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Primary navigation">
          <button
            type="button"
            className={`nav-tab ${activeTab === "markets" ? "active" : ""}`}
            onClick={() => onSelectTab("markets")}
          >
            <span>Markets</span>
            <span className="nav-count">{openMarketsCount}</span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "trade" ? "active" : ""}`}
            onClick={() => onSelectTab("trade")}
          >
            <span>Trade</span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "proofs" ? "active" : ""}`}
            onClick={() => onSelectTab("proofs")}
          >
            <span>Proofs</span>
            <span className="nav-count">{proofsCount}</span>
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === "verify" ? "active" : ""}`}
            onClick={() => onSelectTab("verify")}
          >
            <span>How It Works</span>
          </button>
        </nav>

        <div
          className="wallet-pill"
          title={
            walletError
              ? `Burner status: ${walletError}`
              : "Auto-funded browser burner wallet — Devnet play money only, zero real value"
          }
        >
          <span className={`wallet-dot ${walletStatus}`} aria-hidden="true" />
          <div className="wallet-meta">
            <span className="wallet-bal">
              {walletStatus === "funding" && !walletBalances
                ? "Funding burner…"
                : walletBalances
                  ? `${walletBalances.usdc.toFixed(0)} mUSDC · ${walletBalances.sol.toFixed(3)} SOL`
                  : "Burner offline"}
            </span>
            {addr ? (
              <a
                className="wallet-addr"
                href={solscanAccountUrl(addr, "devnet")}
                target="_blank"
                rel="noreferrer"
              >
                <span>{shortAddr(addr)}</span>
                <ExternalLink size={10} />
              </a>
            ) : (
              <span className="wallet-addr">Initializing…</span>
            )}
          </div>
          <button
            type="button"
            className="btn-reset-wallet"
            onClick={onResetWallet}
            title="Generate a fresh devnet burner wallet"
          >
            <RotateCcw size={12} />
            <span>Reset wallet</span>
          </button>
        </div>
      </div>
    </header>
  );
}
