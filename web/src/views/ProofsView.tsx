import { useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import type { PmAmmClient } from "@pm-amm/sdk";
import { solscanTxUrl } from "@pm-amm/sdk";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Search,
} from "lucide-react";
import { marketsData, proofsList } from "../lib/dataLoader";
import { formatUtcDateTime, shortAddr, solscanAccountUrl } from "../lib/format";
import { formatSolanaTxError } from "../lib/pmamm/txHelpers";
import type { LiveMarketSnapshot, UserPositionBalance } from "../hooks/useMarketsLive";
import type { MarketConfig, MarketKey, ProofFile } from "../types/data";

interface ProofsViewProps {
  selectedEventId?: string;
  onSelectEventId: (id: string) => void;
  snapshots: Record<string, LiveMarketSnapshot>;
  positions: Record<string, UserPositionBalance>;
  client: PmAmmClient | null;
  onRefreshWallet: () => Promise<void>;
  onRefreshMarkets: () => Promise<void>;
}

const PAGE_SIZE = 10;

function formatCompactUsd(val: number): string {
  const abs = Math.abs(val);
  const sign = val < 0 ? "-" : "";
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(1)}k`;
  return `${sign}$${abs.toFixed(0)}`;
}

function shortProofTabLabel(p: ProofFile): string {
  const d = new Date(p.event.at);
  const dateStr = new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(d);
  if (p.event.id.startsWith("nfp")) return `Jobs · ${dateStr}`;
  if (p.event.id.startsWith("fomc")) return `FOMC · ${dateStr}`;
  return `${p.event.id} · ${dateStr}`;
}

export function ProofsView({
  selectedEventId,
  onSelectEventId,
  snapshots,
  positions,
  client,
  onRefreshWallet,
  onRefreshMarkets,
}: ProofsViewProps) {
  const activeProof =
    proofsList.find((p) => p.event.id === selectedEventId) ?? proofsList[0];

  const [subTab, setSubTab] = useState<"items" | "moves">("items");
  const [kindFilter, setKindFilter] = useState<"all" | "increase" | "decrease" | "liquidate">("all");
  const [searchQuery, setSearchQuery] = useState("");
  const [page, setPage] = useState(0);
  const [claimingMarket, setClaimingMarket] = useState<string | null>(null);
  const [claimReceipt, setClaimReceipt] = useState<{ sig: string; label: string } | null>(null);
  const [claimError, setClaimError] = useState<string | null>(null);

  // Check if any devnet market in data/markets.json is resolved and claimable
  const resolvedLiveMarkets = useMemo(() => {
    const out: Array<{ eventTitle: string; key: MarketKey; cfg: MarketConfig; winner: "yes" | "no" }> = [];
    for (const bundle of Object.values(marketsData)) {
      for (const key of ["W", "A", "B", "C"] as const) {
        const cfg = bundle.markets[key];
        if (!cfg) continue;
        const snap = snapshots[cfg.market];
        if (snap?.state.resolved && snap.state.winner) {
          out.push({
            eventTitle: bundle.news.title,
            key,
            cfg,
            winner: snap.state.winner,
          });
        }
      }
    }
    return out;
  }, [snapshots]);

  const filteredItems = useMemo(() => {
    if (!activeProof) return [];
    const q = searchQuery.trim().toLowerCase();
    return activeProof.items.filter((item) => {
      if (kindFilter !== "all") {
        const k = item.kind.toLowerCase();
        const ev = item.event.toLowerCase();
        if (kindFilter === "liquidate" && !k.includes("liquidat") && !ev.includes("liquidat")) {
          return false;
        }
        if (kindFilter === "increase" && k !== "increase") return false;
        if (kindFilter === "decrease" && k !== "decrease") return false;
      }
      if (q) {
        return (
          item.owner.toLowerCase().includes(q) ||
          item.signature.toLowerCase().includes(q) ||
          item.event.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [activeProof, kindFilter, searchQuery]);

  const filteredMoves = useMemo(() => {
    if (!activeProof) return [];
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...activeProof.moves].sort(
      (a, b) => Math.abs(b.netLongChangeUsd) - Math.abs(a.netLongChangeUsd),
    );
    if (!q) return sorted;
    return sorted.filter((m) => m.wallet.toLowerCase().includes(q));
  }, [activeProof, searchQuery]);

  const totalRows = subTab === "items" ? filteredItems.length : filteredMoves.length;
  const totalPages = Math.max(1, Math.ceil(totalRows / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);

  const pageItems = filteredItems.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const pageMoves = filteredMoves.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  const handleClaim = async (marketAddr: string, label: string) => {
    if (!client) return;
    setClaimingMarket(marketAddr);
    setClaimError(null);
    setClaimReceipt(null);
    try {
      const sig = await client.send.claimWinnings(new PublicKey(marketAddr));
      setClaimReceipt({ sig, label });
      await Promise.all([onRefreshWallet(), onRefreshMarkets()]);
    } catch (err) {
      setClaimError(await formatSolanaTxError(err));
    } finally {
      setClaimingMarket(null);
    }
  };

  if (!activeProof) {
    return (
      <section className="event-bundle" style={{ textAlign: "center", padding: 36 }}>
        <h2 className="event-title-min">No proof files found</h2>
        <p className="hero-sub-min">Add resolved JSON files under proofs/ to display results.</p>
      </section>
    );
  }

  const { event, totals, baseline, price, outcomes, cohortHash, cohortSize, rulesHash } =
    activeProof;

  const baseWhalesMoved = baseline.whalesUp + baseline.whalesDown + baseline.whalesFlat;
  const postWhalesMoved = totals.whalesUp + totals.whalesDown + totals.whalesFlat;

  const outcomeW = outcomes.W_whales_buy ?? null;
  const outcomeA = outcomes.A_more_whales_long ?? "NO";
  const outcomeB = outcomes.B_more_liquidations_than_day_before ?? "NO";
  const outcomeC = outcomes.C_price_up ?? "NO";

  return (
    <div className="proofs-view">
      {/* Event Proof Switcher */}
      <div className="market-switcher-bar" style={{ justifyContent: "space-between" }}>
        <div className="switcher-pills" style={{ flexWrap: "wrap", gap: 8 }}>
          {proofsList.map((p) => {
            const active = p.event.id === activeProof.event.id;
            return (
              <button
                key={p.event.id}
                type="button"
                className={`proof-event-pill ${active ? "active" : ""}`}
                onClick={() => {
                  onSelectEventId(p.event.id);
                  setPage(0);
                }}
              >
                {shortProofTabLabel(p)}
              </button>
            );
          })}
        </div>

        <span className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
          {formatUtcDateTime(event.at)}
        </span>
      </div>

      {/* Live Resolved Markets Claim Strip (appears automatically once devnet markets resolve) */}
      {resolvedLiveMarkets.length > 0 && (
        <section className="claim-strip">
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8 }}>
            Resolved Devnet Markets — Claim Winnings
          </div>
          <div className="claim-grid">
            {resolvedLiveMarkets.map(({ eventTitle, key, cfg, winner }) => {
              const pos = positions[cfg.market] ?? { yesBalance: 0, noBalance: 0 };
              const winBal = winner === "yes" ? pos.yesBalance : pos.noBalance;
              return (
                <div key={cfg.market} className="claim-card">
                  <div>
                    <div className="mono" style={{ fontSize: 11, color: "var(--accent-ocean)" }}>
                      {eventTitle} · {key}
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 600 }}>
                      Winner:{" "}
                      <span style={{ color: winner === "yes" ? "var(--yes-bright)" : "var(--no-bright)" }}>
                        {winner.toUpperCase()}
                      </span>{" "}
                      · Your shares: <span className="mono">{winBal.toFixed(2)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!client || winBal <= 0 || claimingMarket === cfg.market}
                    onClick={() => void handleClaim(cfg.market, `${eventTitle} · ${key}`)}
                  >
                    {claimingMarket === cfg.market ? "Claiming…" : "Claim"}
                  </button>
                </div>
              );
            })}
          </div>
          {claimError && (
            <div className="tx-error" style={{ marginTop: 10, marginBottom: 0 }}>
              <AlertTriangle size={14} />
              <span>{claimError}</span>
            </div>
          )}
          {claimReceipt && (
            <div className="receipt-item" style={{ marginTop: 10 }}>
              <CheckCircle2 size={14} color="#14F195" />
              <span style={{ fontSize: 12, flex: 1 }}>Claimed {claimReceipt.label}</span>
              <a
                className="solscan-link"
                href={solscanTxUrl(claimReceipt.sig, "devnet")}
                target="_blank"
                rel="noreferrer"
              >
                <span>Tx</span>
                <ExternalLink size={11} />
              </a>
            </div>
          )}
        </section>
      )}

      {/* Outcomes Strip (A, B, C) */}
      <section className="event-bundle">
        <div className="event-header">
          <div className="event-header-main">
            <div className="event-status-row">
              <span className="status-badge resolved">Verified Proof</span>
              <h1 className="event-title-min">{event.title}</h1>
            </div>
            <div className="event-meta-min">
              <span>{formatUtcDateTime(event.at)}</span>
              <span>·</span>
              <span className="mono">
                Cohort {cohortSize} ({shortAddr(cohortHash, 6, 4)})
              </span>
              <span>·</span>
              <span className="mono" title={`Rules SHA-256: ${rulesHash}`}>
                Rules {shortAddr(rulesHash, 6, 4)}
              </span>
            </div>
          </div>
        </div>

        {outcomeW && (
          <div className="outcome-card" style={{ marginBottom: 14 }}>
            <div className="outcome-top">
              <span className="market-key-pill">Whale move · buy or sell SOL?</span>
              <span className={`outcome-badge ${outcomeW === "YES" ? "yes" : "no"}`}>
                {outcomeW === "YES" ? "A · Whales bought" : "B · Whales sold"}
              </span>
            </div>
            <div className="outcome-metric">
              <strong>{totals.whalesUp}</strong> whales bought vs <strong>{totals.whalesDown}</strong> sold ·
              net {formatCompactUsd(totals.netLongChangeUsd)} SOL long exposure
            </div>
          </div>
        )}

        <p className="mono" style={{ fontSize: 11, color: "var(--text-muted)", margin: "0 0 8px" }}>
          Earlier 3-question format (also resolved from the same proof):
        </p>
        <div className="markets-grid" style={{ marginBottom: 14 }}>
          <div className="outcome-card">
            <div className="outcome-top">
              <span className="market-key-pill">A · Positioning</span>
              <span className={`outcome-badge ${outcomeA === "YES" ? "yes" : "no"}`}>
                {outcomeA}
              </span>
            </div>
            <div className="outcome-metric">
              <strong>{totals.whalesUp}</strong> up / <strong>{totals.whalesDown}</strong> down
            </div>
          </div>

          <div className="outcome-card">
            <div className="outcome-top">
              <span className="market-key-pill">B · Liquidations</span>
              <span className={`outcome-badge ${outcomeB === "YES" ? "yes" : "no"}`}>
                {outcomeB}
              </span>
            </div>
            <div className="outcome-metric">
              <strong>{formatCompactUsd(totals.liquidatedUsd)}</strong> vs{" "}
              {formatCompactUsd(baseline.liquidatedUsd)} prior 24h
            </div>
          </div>

          <div className="outcome-card">
            <div className="outcome-top">
              <span className="market-key-pill">C · SOL Price</span>
              <span className={`outcome-badge ${outcomeC === "YES" ? "yes" : "no"}`}>
                {outcomeC}
              </span>
            </div>
            <div className="outcome-metric">
              <span className="mono">
                ${price.atNews.toFixed(2)} → ${price.windowEndAverage.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        {/* 24h Before vs 24h After Stats Row */}
        <div className="comparison-strip">
          <div className="comp-item">
            <span className="comp-label">Whales moved (24h before → after)</span>
            <span className="mono comp-val">
              {baseWhalesMoved} → <strong>{postWhalesMoved}</strong>
            </span>
          </div>
          <div className="comp-item">
            <span className="comp-label">On-chain events</span>
            <span className="mono comp-val">
              {baseline.eventsCounted} → <strong>{totals.eventsCounted}</strong>
            </span>
          </div>
          <div className="comp-item">
            <span className="comp-label">Net SOL long Δ (24h post)</span>
            <span
              className="mono comp-val"
              style={{
                color:
                  totals.netLongChangeUsd >= 0 ? "var(--yes-bright)" : "var(--no-bright)",
              }}
            >
              {totals.netLongChangeUsd >= 0 ? "+" : ""}
              {formatCompactUsd(totals.netLongChangeUsd)}
            </span>
          </div>
          <div className="comp-item">
            <span className="comp-label">Baseline net long Δ</span>
            <span className="mono comp-val">
              {baseline.netLongChangeUsd >= 0 ? "+" : ""}
              {formatCompactUsd(baseline.netLongChangeUsd)}
            </span>
          </div>
        </div>
      </section>

      {/* Auditable On-Chain Table */}
      <section className="event-bundle">
        <div className="proof-table-toolbar">
          <div className="switcher-pills">
            <button
              type="button"
              className={`switcher-pill ${subTab === "items" ? "active" : ""}`}
              onClick={() => {
                setSubTab("items");
                setPage(0);
              }}
            >
              On-Chain Events ({activeProof.items.length})
            </button>
            <button
              type="button"
              className={`switcher-pill ${subTab === "moves" ? "active" : ""}`}
              onClick={() => {
                setSubTab("moves");
                setPage(0);
              }}
            >
              Whale Summary ({activeProof.moves.length})
            </button>
          </div>

          <div className="proof-filters">
            {subTab === "items" && (
              <div className="switcher-pills">
                {(
                  [
                    ["all", "All"],
                    ["increase", "Increase"],
                    ["decrease", "Decrease"],
                    ["liquidate", "Liquidations"],
                  ] as const
                ).map(([val, lbl]) => (
                  <button
                    key={val}
                    type="button"
                    className={`switcher-pill ${kindFilter === val ? "active" : ""}`}
                    onClick={() => {
                      setKindFilter(val);
                      setPage(0);
                    }}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            )}

            <div className="proof-search">
              <Search size={13} />
              <input
                type="text"
                placeholder="Filter wallet or tx…"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setPage(0);
                }}
              />
            </div>
          </div>
        </div>

        <div className="table-wrap">
          {subTab === "items" ? (
            <table className="proof-table">
              <thead>
                <tr>
                  <th>Time (UTC)</th>
                  <th>Whale</th>
                  <th>Event</th>
                  <th>Side</th>
                  <th>Position Size</th>
                  <th>Price</th>
                  <th>Verify</th>
                </tr>
              </thead>
              <tbody>
                {pageItems.map((item) => (
                  <tr key={item.signature}>
                    <td className="mono" style={{ color: "var(--text-secondary)" }}>
                      {new Date(item.timestamp * 1000).toISOString().slice(11, 19)}
                    </td>
                    <td className="mono">
                      <a
                        className="solscan-link"
                        href={solscanAccountUrl(item.owner, "mainnet")}
                        target="_blank"
                        rel="noreferrer"
                      >
                        {shortAddr(item.owner)}
                      </a>
                    </td>
                    <td>
                      <span
                        className={`kind-tag ${
                          item.kind === "increase"
                            ? "up"
                            : item.kind === "decrease"
                              ? "down"
                              : "liq"
                        }`}
                      >
                        {item.event.replace("Event", "")}
                      </span>
                    </td>
                    <td className="mono" style={{ textTransform: "uppercase", fontSize: 11 }}>
                      {item.side}
                    </td>
                    <td className="mono">{formatCompactUsd(item.positionSizeUsd)}</td>
                    <td className="mono">${item.priceUsd.toFixed(2)}</td>
                    <td>
                      <a
                        className="solscan-link"
                        href={item.explorer}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <span>Solscan</span>
                        <ExternalLink size={11} />
                      </a>
                    </td>
                  </tr>
                ))}
                {pageItems.length === 0 && (
                  <tr>
                    <td colSpan={7} style={{ textAlign: "center", color: "var(--text-muted)", padding: 24 }}>
                      No matching events
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table className="proof-table">
              <thead>
                <tr>
                  <th>Whale Wallet</th>
                  <th>Direction</th>
                  <th>Net Long Δ</th>
                  <th>Events</th>
                  <th>Solscan</th>
                </tr>
              </thead>
              <tbody>
                {pageMoves.map((m) => (
                  <tr key={m.wallet}>
                    <td className="mono">{shortAddr(m.wallet, 6, 6)}</td>
                    <td>
                      <span
                        className={`kind-tag ${
                          m.direction === "up" ? "up" : m.direction === "down" ? "down" : "flat"
                        }`}
                      >
                        {m.direction.toUpperCase()}
                      </span>
                    </td>
                    <td
                      className="mono"
                      style={{
                        color:
                          m.netLongChangeUsd > 0
                            ? "var(--yes-bright)"
                            : m.netLongChangeUsd < 0
                              ? "var(--no-bright)"
                              : "var(--text-secondary)",
                      }}
                    >
                      {m.netLongChangeUsd > 0 ? "+" : ""}
                      {formatCompactUsd(m.netLongChangeUsd)}
                    </td>
                    <td className="mono">{m.events}</td>
                    <td>
                      <a
                        className="solscan-link"
                        href={solscanAccountUrl(m.wallet, "mainnet")}
                        target="_blank"
                        rel="noreferrer"
                      >
                        <span>Account</span>
                        <ExternalLink size={11} />
                      </a>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {/* Pagination */}
        <div className="pagination-bar">
          <span className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
            Page {safePage + 1} / {totalPages} · {totalRows} rows
          </span>
          <div style={{ display: "flex", gap: 6 }}>
            <button
              type="button"
              className="btn-refresh"
              disabled={safePage === 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
            >
              <ChevronLeft size={13} />
              <span>Prev</span>
            </button>
            <button
              type="button"
              className="btn-refresh"
              disabled={safePage >= totalPages - 1}
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
            >
              <span>Next</span>
              <ChevronRight size={13} />
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
