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
  sideLabels,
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
import type { MarketConfig } from "../types/data";

interface MarketsHomeViewProps {
  snapshots: Record<string, LiveMarketSnapshot>;
  loadingLive: boolean;
  lastUpdatedAt: number | null;
  rpcError: string | null;
  onRefreshLive: () => void;
  onSelectMarketToTrade: (marketAddress: string) => void;
  onGoToProofs: (eventId?: string) => void;
  onGoToVerify: () => void;
}

function shortSourceLabel(source: string): string {
  if (source.includes("bls.gov")) return "BLS";
  if (source.includes("federalreserve.gov")) return "Federal Reserve";
  return source.split(" ")[0];
}

export function MarketsHomeView({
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

  const bundles = Object.entries(marketsData).sort(
    ([, a], [, b]) => new Date(a.news.at).getTime() - new Date(b.news.at).getTime(),
  );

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
        <div className="hero-minimal-top">
          <div>
            <h1 className="hero-title-min">Bet on how Solana whales react.</h1>
            <p className="hero-sub-min">
              One market per news: <strong>whales buy SOL</strong> or <strong>whales sell SOL</strong>.
            </p>
            <p className="hero-sub-min" style={{ marginTop: 4 }}>
              The blockchain is the referee — no oracle. 153 Jupiter Perps whales · verified on-chain.
            </p>
          </div>

          <div className="sync-inline" style={{ marginTop: 0 }}>
            <span className={`sync-dot ${rpcError ? "warn" : "ok"}`} />
            <span className="mono">
              {rpcError
                ? "Devnet offline (static mode)"
                : loadingLive && !lastUpdatedAt
                  ? "Syncing…"
                  : lastUpdatedAt
                    ? `Devnet · ${new Date(lastUpdatedAt).toLocaleTimeString()}`
                    : "Devnet live"}
            </span>
            <button
              type="button"
              className="btn-icon-min"
              onClick={onRefreshLive}
              title="Refresh live devnet prices"
            >
              <RefreshCw size={12} />
            </button>
          </div>
        </div>
      </section>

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

            <div className="markets-grid">
              {marketKeys.map((key) => {
                const cfg = bundle.markets[key]!;
                const copy = MARKET_QUESTION_COPY[key];
                const labels = sideLabels(key);
                const snap = snapshots[cfg.market];
                const yesPrice = snap ? snap.state.price : 0.5;
                const noPrice = 1 - yesPrice;
                const yesPct = Math.round(yesPrice * 100);
                const resolved = snap?.state.resolved ?? false;
                const winner = snap?.state.winner ?? null;
                const expired = snap ? snap.state.expired : cfg.endTs * 1000 <= nowMs;

                return (
                  <article
                    key={cfg.market}
                    className="market-card"
                    style={key === "W" ? { gridColumn: "1 / -1" } : undefined}
                  >
                    <div>
                      <div className="market-top" style={{ marginBottom: 8 }}>
                        <span className="market-key-pill" title={copy.rule}>
                          {copy.badge}
                          <Info size={11} style={{ marginLeft: 5, opacity: 0.75 }} />
                        </span>
                        <a
                          className="solscan-link"
                          href={solscanAccountUrl(cfg.market, "devnet")}
                          target="_blank"
                          rel="noreferrer"
                          title="View on Solscan Devnet"
                        >
                          <span>{shortAddr(cfg.market)}</span>
                          <ExternalLink size={11} />
                        </a>
                      </div>

                      <h3 className="market-question-min">{copy.title}</h3>
                    </div>

                    <div>
                      <div className="price-box" style={{ marginBottom: 10 }}>
                        <div className="price-header">
                          <span>Current market price</span>
                          <span className="mono">{cfg.liquidityMusdc} mUSDC</span>
                        </div>

                        <div className="price-values">
                          <span className="price-yes">{labels.yes} {formatUsdPrice(yesPrice)}</span>
                          <span className="price-no">{labels.no} {formatUsdPrice(noPrice)}</span>
                        </div>

                        <div className="price-bar" aria-label={`YES price ${yesPct}%`}>
                          <div
                            className="price-bar-yes"
                            style={{ width: `${Math.max(4, Math.min(96, yesPct))}%` }}
                          />
                        </div>
                      </div>

                      {resolved && winner ? (
                        <button
                          type="button"
                          className="btn-secondary market-cta"
                          onClick={() => onGoToProofs(eventId)}
                        >
                          <span>Resolved: {winner === "yes" ? labels.yes : labels.no} · Claim</span>
                          <ArrowRight size={14} />
                        </button>
                      ) : expired ? (
                        <button
                          type="button"
                          className="btn-secondary market-cta"
                          onClick={() => onSelectMarketToTrade(cfg.market)}
                        >
                          <span>Closed</span>
                          <ArrowRight size={14} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-primary market-cta"
                          onClick={() => onSelectMarketToTrade(cfg.market)}
                        >
                          <span>Trade</span>
                          <ArrowRight size={14} />
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        );
      })}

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
