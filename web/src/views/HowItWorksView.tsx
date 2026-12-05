import { useMemo, useState } from "react";
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Search,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { candidatesData, cohortData, proofsList } from "../lib/dataLoader";
import { formatUtcDateTime, shortAddr, solscanAccountUrl } from "../lib/format";
import { DEVNET } from "../lib/pmamm/burner";

interface HowItWorksViewProps {
  onGoToProofs: (eventId: string) => void;
}

const COHORT_PAGE_SIZE = 8;

const EVENT_SHORT: Record<string, string> = { nfp: "US Jobs", fomc: "FOMC", cpi: "US CPI", imp: "US Imports" };

function shortEventTitle(id: string, at: string, fallback: string): string {
  const prefix = EVENT_SHORT[id.split("-")[0]];
  if (!prefix) return fallback;
  const d = new Date(at).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return `${prefix} · ${d}`;
}

function fmtUsdCompact(val: number): string {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `$${(abs / 1_000).toFixed(1)}k`;
  return `$${abs.toFixed(0)}`;
}

export function HowItWorksView({ onGoToProofs }: HowItWorksViewProps) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);

  const solOi = cohortData.openInterest?.SOL;
  const activeBeforeBotFilter = cohortData.members.length + cohortData.rejected.length;
  const activeIn30d =
    cohortData.members.filter((m) => m.positionTx30d > 0).length +
    cohortData.rejected.length;

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = cohortData.members;
    if (!q) return list;
    return list.filter((m) => m.wallet.toLowerCase().includes(q));
  }, [search]);

  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / COHORT_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageMembers = filteredMembers.slice(
    safePage * COHORT_PAGE_SIZE,
    (safePage + 1) * COHORT_PAGE_SIZE,
  );

  return (
    <div className="verify-view">
      {/* 1. Whale Thermometer (Section 4) */}
      <section className="event-bundle">
        <div className="event-header">
          <div className="event-header-main">
            <h1 className="event-title-min">Whale Thermometer · Before vs. After</h1>
            <div className="event-meta-min">
              <span>24h pre-news baseline vs. 24h post-news across the 153-whale cohort</span>
            </div>
          </div>
        </div>

        <div className="thermo-grid">
          {proofsList.map((p) => {
            const baseWhales =
              p.baseline.whalesUp + p.baseline.whalesDown + p.baseline.whalesFlat;
            const postWhales = p.totals.whalesUp + p.totals.whalesDown + p.totals.whalesFlat;
            const maxWhales = Math.max(baseWhales, postWhales, 1);
            const maxEvents = Math.max(p.baseline.eventsCounted, p.totals.eventsCounted, 1);
            const outcomeW = p.outcomes.W_whales_buy ?? p.outcomes.A_more_whales_long ?? "NO";

            return (
              <div key={p.event.id} className="thermo-card">
                <div className="thermo-top">
                  <div>
                    <div className="thermo-title">
                      {shortEventTitle(p.event.id, p.event.at, p.event.title)}
                    </div>
                    <div className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
                      {formatUtcDateTime(p.event.at)}
                    </div>
                  </div>
                  <span className={`outcome-badge ${outcomeW === "YES" ? "yes" : "no"}`}>
                    {outcomeW === "YES" ? "Whales bought" : "Whales sold"}
                  </span>
                </div>

                {/* Whales Active Bar */}
                <div className="thermo-metric">
                  <div className="thermo-row-lbl">
                    <span>Whales moved</span>
                    <span className="mono">
                      {baseWhales} → <strong>{postWhales}</strong>
                    </span>
                  </div>
                  <div className="thermo-bars">
                    <div
                      className="thermo-bar before"
                      style={{ width: `${(baseWhales / maxWhales) * 100}%` }}
                      title={`24h before: ${baseWhales}`}
                    />
                    <div
                      className="thermo-bar after"
                      style={{ width: `${(postWhales / maxWhales) * 100}%` }}
                      title={`24h after: ${postWhales}`}
                    />
                  </div>
                </div>

                {/* Events Bar */}
                <div className="thermo-metric">
                  <div className="thermo-row-lbl">
                    <span>Perps events</span>
                    <span className="mono">
                      {p.baseline.eventsCounted} → <strong>{p.totals.eventsCounted}</strong>
                    </span>
                  </div>
                  <div className="thermo-bars">
                    <div
                      className="thermo-bar before"
                      style={{ width: `${(p.baseline.eventsCounted / maxEvents) * 100}%` }}
                      title={`24h before: ${p.baseline.eventsCounted}`}
                    />
                    <div
                      className="thermo-bar after"
                      style={{ width: `${(p.totals.eventsCounted / maxEvents) * 100}%` }}
                      title={`24h after: ${p.totals.eventsCounted}`}
                    />
                  </div>
                </div>

                <div className="thermo-foot">
                  <span className="mono" style={{ fontSize: 12 }}>
                    {p.totals.whalesUp} up / {p.totals.whalesDown} down ·{" "}
                    {fmtUsdCompact(p.totals.liquidatedUsd)} liq
                  </span>
                  <button
                    type="button"
                    className="btn-ghost"
                    style={{ padding: "4px 8px", fontSize: 12 }}
                    onClick={() => onGoToProofs(p.event.id)}
                  >
                    <span>Proofs</span>
                    <ArrowRight size={12} style={{ marginLeft: 4, verticalAlign: "-1px" }} />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="thermo-legend">
          <span>
            <i className="legend-dot before" /> 24h before news
          </span>
          <span>
            <i className="legend-dot after" /> 24h after news
          </span>
        </div>
      </section>

      {/* 2. Data-Driven Cohort Pivot + Verification */}
      <div className="verify-two-col">
        <section className="event-bundle" style={{ marginBottom: 0 }}>
          <h2 className="event-title-min" style={{ marginBottom: 12 }}>
            Why Jupiter Perps Whales
          </h2>

          <div className="pivot-list">
            <div className="pivot-item discarded">
              <XCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                  Top Balance Wallets — 3 / {candidatesData.candidates.length} active in 30d
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Custodies &amp; treasuries rarely trade. Measured and discarded.
                </div>
              </div>
            </div>

            <div className="pivot-item kept">
              <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} />
              <div>
                <div style={{ fontWeight: 600, fontSize: 13.5 }}>
                  Perps Traders — {activeIn30d} / {activeBeforeBotFilter} active →{" "}
                  {cohortData.members.length} frozen
                </div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  &ge;$100k open on Jupiter Perps ·{" "}
                  {solOi
                    ? `${fmtUsdCompact(solOi.long)} SOL long / ${fmtUsdCompact(solOi.short)} short`
                    : "SOL only"}
                  .
                </div>
              </div>
            </div>
          </div>

          <div className="rejected-box">
            <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginBottom: 6 }}>
              Bot filter removed {cohortData.rejected.length} high-frequency accounts:
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {cohortData.rejected.map((r) => (
                <a
                  key={r.wallet}
                  className="rejected-pill"
                  href={solscanAccountUrl(r.wallet, "mainnet")}
                  target="_blank"
                  rel="noreferrer"
                >
                  <span className="mono">{shortAddr(r.wallet)}</span>
                  <span>· {r.reason.replace("too_many_position_tx: ", "")}</span>
                  <ExternalLink size={10} />
                </a>
              ))}
            </div>
          </div>
        </section>

        <section className="event-bundle" style={{ marginBottom: 0 }}>
          <h2 className="event-title-min" style={{ marginBottom: 12 }}>
            Free On-Chain Verification &amp; Limits
          </h2>

          <div className="verify-steps">
            <div className="verify-step">
              <ShieldCheck size={14} color="#38BDF8" />
              <span>Jupiter Perps events decoded via public on-chain Anchor IDL</span>
            </div>
            <div className="verify-step">
              <ShieldCheck size={14} color="#38BDF8" />
              <span>Market C resolved from on-chain Pyth SOL/USD</span>
            </div>
            <div className="verify-step">
              <ShieldCheck size={14} color="#14F195" />
              <span>Settled on PREDICT pm-AMM (Solana Devnet)</span>
            </div>
          </div>

          <div className="limits-box">
            <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--warn-color)", marginBottom: 6 }}>
              Honest Limitations
            </div>
            <ul className="limits-list">
              <li>Small active sample per release (15–40 whales; 3–4 wallets can sway Market A).</li>
              <li>Two backtests do not prove causation (Nov 6 jobs saw more activity prior).</li>
              <li>Leveraged perps traders, not net-worth holders.</li>
              <li>Resolution is triggered by our public-event script; on-chain resolver comes next.</li>
            </ul>
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 12 }}>
            <a
              className="btn-secondary"
              href={solscanAccountUrl(DEVNET.programId.toBase58(), "devnet")}
              target="_blank"
              rel="noreferrer"
            >
              <span>pm-AMM Program</span>
              <ExternalLink size={13} />
            </a>
            <a
              className="btn-secondary"
              href="https://predict-pm-amm.dev/hackathon.md"
              target="_blank"
              rel="noreferrer"
            >
              <span>PREDICT Docs</span>
              <ExternalLink size={13} />
            </a>
            <a
              className="btn-secondary"
              href="https://github.com/thomasskarp/whale-reaction"
              target="_blank"
              rel="noreferrer"
            >
              <span>GitHub Repo</span>
              <ExternalLink size={13} />
            </a>
          </div>
        </section>
      </div>

      {/* 3. Frozen 153-Whale Cohort Table (Section 5) */}
      <section className="event-bundle" style={{ marginTop: 18 }}>
        <div className="proof-table-toolbar">
          <div>
            <h2 className="event-title-min">
              Frozen Cohort ({cohortData.members.length} Whales)
            </h2>
            <div className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
              SHA-256: {shortAddr(cohortData.hash, 10, 8)} · Frozen{" "}
              {formatUtcDateTime(cohortData.frozenAt)}
            </div>
          </div>

          <div className="proof-search">
            <Search size={13} />
            <input
              type="text"
              placeholder="Search whale wallet…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(0);
              }}
            />
          </div>
        </div>

        <div className="table-wrap">
          <table className="proof-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Wallet</th>
                <th>Open Perps Size</th>
                <th>30d Position Tx</th>
                <th>Solscan</th>
              </tr>
            </thead>
            <tbody>
              {pageMembers.map((m, idx) => (
                <tr key={m.wallet}>
                  <td className="mono" style={{ color: "var(--text-muted)" }}>
                    {safePage * COHORT_PAGE_SIZE + idx + 1}
                  </td>
                  <td className="mono">{shortAddr(m.wallet, 8, 6)}</td>
                  <td className="mono">{fmtUsdCompact(m.openUsd)}</td>
                  <td className="mono">{m.positionTx30d}</td>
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
        </div>

        <div className="pagination-bar">
          <span className="mono" style={{ fontSize: 11.5, color: "var(--text-muted)" }}>
            Page {safePage + 1} / {totalPages} · {filteredMembers.length} whales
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
