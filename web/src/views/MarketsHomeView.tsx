import { useEffect, useState } from "react";
import {
  ArrowRight,
  ExternalLink,
  Info,
  RefreshCw,
} from "lucide-react";
import {
  MARKET_QUESTION_COPY,
  eventsData,
  isLegacyBundle,
  marketsData,
  visibleKeys,
} from "../lib/dataLoader";
import {
  formatCountdown,
  formatUsdPrice,
  formatUtcDateTime,
  shortAddr,
  solscanAccountUrl,
} from "../lib/format";
import type { LiveMarketSnapshot } from "../hooks/useMarketsLive";
import type { Connection } from "@solana/web3.js";
import { RecentTrades } from "../components/RecentTrades";
import type { MarketConfig } from "../types/data";

interface MarketsHomeViewProps {
  connection: Connection;
  snapshots: Record<string, LiveMarketSnapshot>;
  loadingLive: boolean;
  lastUpdatedAt: number | null;
  rpcError: string | null;
  onRefreshLive: () => void;
  onSelectMarketToTrade: (marketAddress: string, side?: "yes" | "no") => void;
  onGoToProofs: (eventId?: string) => void;
  onGoToVerify: () => void;
}

function shortSourceLabel(source: string): string {
  if (source.includes("bls.gov")) return "BLS";
  if (source.includes("federalreserve.gov")) return "Federal Reserve";
  return source.split(" ")[0];
}

export function MarketsHomeView({
  connection,
  snapshots,
  loadingLive,
  lastUpdatedAt,
  rpcError,
  onRefreshLive,
  onSelectMarketToTrade,
  onGoToProofs,
  onGoToVerify: _onGoToVerify,
}: MarketsHomeViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Open markets first (soonest on top), then closed ones (most recent first).
  const isOpen = (b: (typeof marketsData)[string]) => new Date(b.news.at).getTime() - 60_000 > nowMs;
  const bundles = Object.entries(marketsData).sort(([, a], [, b]) => {
    const oa = isOpen(a), ob = isOpen(b);
    if (oa !== ob) return oa ? -1 : 1;
    const d = new Date(a.news.at).getTime() - new Date(b.news.at).getTime();
    return oa ? d : -d;
  });

  const allMarkets: MarketConfig[] = bundles.flatMap(([, bundle]) =>
    visibleKeys(bundle)
      .map((k) => bundle.markets[k])
      .filter((m): m is MarketConfig => Boolean(m)),
  );

  const openCount = allMarkets.filter((m) => {
    const snap = snapshots[m.market];
    if (snap) return !snap.state.expired && !snap.state.resolved;
    return m.endTs * 1000 > nowMs;
  }).length;

  const queuedEvents = eventsData.events.filter(
    (ev) => !marketsData[ev.id] && new Date(ev.at).getTime() > nowMs,
  );

  return (
    <div>
      {/* Minimal Hero */}
      <section className="hero-minimal">
        <p className="hero-eyebrow-min">Solana devnet · Jupiter Perps · PREDICT pm-AMM</p>
        <h1 className="hero-title-min">
          Bet on how Solana <em>whales</em> react.
        </h1>
        <p className="hero-sub-min">
          One market per big US release: do the 153 largest perps traders <strong>buy</strong> or{" "}
          <strong>sell</strong> SOL? Settled from on-chain data. No oracle, no referee.
        </p>
        <div className="sync-inline hero-sync">
          <span className={`sync-dot ${rpcError ? "warn" : "ok"}`} />
          <span className="mono">
            {rpcError
              ? "Devnet offline (static mode)"
              : loadingLive && !lastUpdatedAt
                ? "Syncing…"
                : lastUpdatedAt
                  ? `Live on devnet · ${new Date(lastUpdatedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
                  : "Devnet live"}
          </span>
          <button
            type="button"
            className="btn-icon-min"
            onClick={onRefreshLive}
            title="Refresh live devnet prices"
            aria-label="Refresh live devnet prices"
          >
            <RefreshCw size={12} />
          </button>
        </div>
      </section>

      <ul className="virtues" aria-label="Why Whale Reaction">
        <li>
          <span className="virtue-k">01</span>
          <strong>No oracle, no referee</strong>
          <span>The answer is already on Solana: every whale move is a public Jupiter Perps event.</span>
        </li>
        <li>
          <span className="virtue-k">02</span>
          <strong>Verify it in one click</strong>
          <span>Every counted move links to Solscan. Anyone can rerun the count and get the same result.</span>
        </li>
        <li>
          <span className="virtue-k">03</span>
          <strong>Bet in one tap</strong>
          <span>No wallet to install. You get test SOL and 50 mUSDC the moment you open the page.</span>
        </li>
      </ul>

      {/* Empty-state Fallback */}
      {openCount === 0 && (
        <div className="empty-markets-banner">
          <div>
            <h3>No open markets right now — check past results</h3>
            <p>All listed devnet markets have closed.</p>
          </div>
          <button type="button" className="btn-primary" onClick={() => onGoToProofs()}>
            <span>Results &amp; Proofs</span>
            <ArrowRight size={14} />
          </button>
        </div>
      )}

      {/* Event Bundles */}
      {bundles.map(([eventId, bundle]) => {
        const marketKeys = visibleKeys(bundle);
        const legacy = isLegacyBundle(bundle);
        const key0 = marketKeys[0];
        const firstMarket = marketKeys.length > 0 ? bundle.markets[marketKeys[0]]! : null;
        const closeTs =
          firstMarket?.endTs ?? Math.floor(new Date(bundle.news.at).getTime() / 1000 - 60);

        const anyResolved = marketKeys.some(
          (k) => snapshots[bundle.markets[k]!.market]?.state.resolved,
        );
        const allClosed = marketKeys.every((k) => {
          const m = bundle.markets[k]!;
          const snap = snapshots[m.market];
          return snap ? snap.state.expired || snap.state.resolved : m.endTs * 1000 <= nowMs;
        });

        const eventStatusClass = anyResolved ? "resolved" : allClosed ? "closed" : "open";
        const eventStatusLabel = anyResolved ? "Resolved" : allClosed ? "Closed" : "Open";

        return (
          <section key={eventId} className="event-bundle">
            <div className="event-header">
              <div className="event-header-main">
                <div className="event-status-row">
                  <span className={`status-badge ${eventStatusClass}`}>{eventStatusLabel}</span>
                  <h2 className="event-title-min">{bundle.news.title}</h2>
                </div>
                <div className="event-meta-min" title={bundle.news.source}>
                  <span>{formatUtcDateTime(bundle.news.at)}</span>
                  <span>·</span>
                  <span>{shortSourceLabel(bundle.news.source)}</span>
                  {legacy && (
                    <>
                      <span>·</span>
                      <span>Earlier 3-question format (first live cycle)</span>
                    </>
                  )}
                </div>
              </div>

              <div className="countdown-min">
                <span className="countdown-label-min">Closes in</span>
                <span className={`countdown-value-min ${allClosed ? "closed" : ""}`}>
                  {formatCountdown(closeTs, nowMs)}
                </span>
              </div>
            </div>

            {key0 === "W" ? (
              (() => {
                const cfg = bundle.markets.W!;
                const snap = snapshots[cfg.market];
                const yesPrice = snap ? snap.state.price : 0.5;
                const resolved = snap?.state.resolved ?? false;
                const winner = snap?.state.winner ?? null;
                const expired = snap ? snap.state.expired : cfg.endTs * 1000 <= nowMs;
                const sides = [
                  { side: "yes" as const, letter: "A", label: "Whales buy SOL", price: yesPrice },
                  { side: "no" as const, letter: "B", label: "Whales sell SOL", price: 1 - yesPrice },
                ];
                return (
                  <div className="tide">
                    <div className="tide-head">
                      <h3 className="tide-question">Will the whales buy or sell SOL?</h3>
                      <span className="tide-rule" title={MARKET_QUESTION_COPY.W.rule}>
                        <Info size={12} /> How it settles
                      </span>
                    </div>
                    <div className="tide-sides">
                      {sides.map((o) => {
                        const won = resolved && winner === o.side;
                        return (
                          <button
                            key={o.side}
                            type="button"
                            className={`tide-side ${o.side} ${won ? "won" : ""}`}
                            disabled={expired && !resolved}
                            onClick={() =>
                              resolved ? onGoToProofs(eventId) : onSelectMarketToTrade(cfg.market, o.side)
                            }
                          >
                            <span className="tide-letter">{o.letter}</span>
                            <span className="tide-label">{o.label}</span>
                            <span className="tide-price mono">
                              {won ? "Won" : formatUsdPrice(o.price)}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                    <div className="tide-bar" aria-label={`Whales buy ${Math.round(yesPrice * 100)}%`}>
                      <span style={{ width: `${Math.max(3, Math.min(97, yesPrice * 100))}%` }} />
                    </div>
                    <div className="tide-foot">
                      <span className="mono">{cfg.liquidityMusdc} mUSDC pool</span>
                      <span>·</span>
                      <span>{expired ? (resolved ? "Settled on-chain" : "Betting closed · settling") : "Closes 1 min before the release"}</span>
                      <a
                        className="solscan-link tide-link"
                        href={solscanAccountUrl(cfg.market, "devnet")}
                        target="_blank"
                        rel="noreferrer"
                        title="Market account on Solscan (devnet)"
                      >
                        <span>{shortAddr(cfg.market)}</span>
                        <ExternalLink size={11} />
                      </a>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="legacy-list">
                {marketKeys.map((key) => {
                  const cfg = bundle.markets[key]!;
                  const copy = MARKET_QUESTION_COPY[key];
                  const snap = snapshots[cfg.market];
                  const yesPrice = snap ? snap.state.price : 0.5;
                  const resolved = snap?.state.resolved ?? false;
                  const winner = snap?.state.winner ?? null;
                  return (
                    <div key={cfg.market} className="legacy-row" title={copy.rule}>
                      <span className="legacy-key mono">{key}</span>
                      <span className="legacy-q">{copy.title}</span>
                      <span className="legacy-price mono">
                        {resolved && winner ? `Result: ${winner.toUpperCase()}` : `YES ${formatUsdPrice(yesPrice)}`}
                      </span>
                      <a
                        className="solscan-link"
                        href={solscanAccountUrl(cfg.market, "devnet")}
                        target="_blank"
                        rel="noreferrer"
                        aria-label="Market account on Solscan"
                      >
                        <ExternalLink size={11} />
                      </a>
                    </div>
                  );
                })}
                {legacy && (
                  <button type="button" className="legacy-proofs" onClick={() => onGoToProofs(eventId)}>
                    See the proofs <ArrowRight size={12} />
                  </button>
                )}
              </div>
            )}
          </section>
        );
      })}

      <RecentTrades connection={connection} />

      {/* Minimalist Upcoming Queue */}
      {queuedEvents.map((ev) => (
        <div key={ev.id} className="upcoming-min">
          <span>
            Queued: <strong>{ev.title}</strong> · {formatUtcDateTime(ev.at)}
          </span>
          <span className="mono" style={{ fontSize: 11, color: "var(--text-muted)" }}>
            {ev.verified ? "Confirmed" : "Date unconfirmed"}
          </span>
        </div>
      ))}
    </div>
  );
}
