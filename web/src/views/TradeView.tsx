import { useEffect, useMemo, useState } from "react";
import { PublicKey } from "@solana/web3.js";
import type { PmAmmClient, Side, SwapDirection } from "@pm-amm/sdk";
import { solscanTxUrl } from "@pm-amm/sdk";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Info,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { MARKET_QUESTION_COPY, getAllMarketEntries, marketsData, sideLabels, visibleKeys } from "../lib/dataLoader";
import {
  formatCountdown,
  formatUsdPrice,
  formatUtcDateTime,
  shortAddr,
  solscanAccountUrl,
} from "../lib/format";
import { minOutput, quoteSwap } from "../lib/pmamm/pm-amm-helpers";
import type { Balances } from "../lib/pmamm/burner";
import type { LiveMarketSnapshot, UserPositionBalance } from "../hooks/useMarketsLive";
import { formatSolanaTxError, type TradeReceipt } from "../lib/pmamm/txHelpers";

interface TradeViewProps {
  selectedMarketAddr: string;
  /** Side picked on the markets page (A buy = yes, B sell = no). */
  preferredSide?: "yes" | "no" | null;
  onSelectMarket: (addr: string) => void;
  snapshots: Record<string, LiveMarketSnapshot>;
  positions: Record<string, UserPositionBalance>;
  client: PmAmmClient | null;
  walletPublicKey: PublicKey | null;
  walletBalances: Balances | null;
  onRefreshWallet: () => Promise<void>;
  onRefreshMarkets: () => Promise<void>;
  onGoToProofs: (eventId: string) => void;
}

const PRESET_AMOUNTS = [5, 10, 25];

const EVENT_SHORT: Record<string, string> = { nfp: "Jobs", fomc: "Fed", cpi: "CPI", imp: "Imports" };

function switcherLabel(eventId: string): string {
  const m = eventId.match(/^([a-z]+)-\d{4}-(\d{2})-(\d{2})$/);
  if (!m) return eventId;
  return `${EVENT_SHORT[m[1]] ?? m[1]} ${m[2]}/${m[3]}`;
}

export function TradeView({
  selectedMarketAddr,
  preferredSide,
  onSelectMarket,
  snapshots,
  positions,
  client,
  walletPublicKey,
  walletBalances,
  onRefreshWallet,
  onRefreshMarkets,
  onGoToProofs,
}: TradeViewProps) {
  const allEntries = useMemo(() => getAllMarketEntries(), []);
  // Default to the soonest market that is still open, not the oldest one.
  const firstOpen = allEntries.find((e) => e.config.endTs * 1000 > Date.now()) ?? allEntries[0];
  const activeEntry = allEntries.find((e) => e.config.market === selectedMarketAddr) ?? firstOpen;

  const [side, setSide] = useState<Side>(preferredSide ?? "yes");
  useEffect(() => {
    if (preferredSide) setSide(preferredSide);
  }, [preferredSide, selectedMarketAddr]);
  const [amountUsdc, setAmountUsdc] = useState<number>(5);
  const [customInput, setCustomInput] = useState<string>("5");
  const [submitting, setSubmitting] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const [txError, setTxError] = useState<string | null>(null);
  const [receipts, setReceipts] = useState<TradeReceipt[]>([]);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  if (!activeEntry) {
    return (
      <section className="event-bundle" style={{ textAlign: "center", padding: 36 }}>
        <h2 className="event-title-min">No markets configured</h2>
        <p className="hero-sub-min">Add markets to data/markets.json to trade.</p>
      </section>
    );
  }

  const { eventId, bundle, marketKey, config } = activeEntry;
  const copy = MARKET_QUESTION_COPY[marketKey];
  const labels = sideLabels(marketKey);
  const snap = snapshots[config.market];
  const pos = positions[config.market] ?? { yesBalance: 0, noBalance: 0 };

  const yesPrice = snap ? snap.state.price : 0.5;
  const noPrice = 1 - yesPrice;
  const yesPct = Math.round(yesPrice * 100);
  const expired = snap ? snap.state.expired : config.endTs * 1000 <= nowMs;
  const resolved = snap?.state.resolved ?? false;
  const winner = snap?.state.winner ?? null;

  const direction: SwapDirection = side === "yes" ? "usdcToYes" : "usdcToNo";
  const amountMicro = Math.max(0, Math.round(amountUsdc * 1_000_000));

  const liveQuote = useMemo(() => {
    if (!snap || snap.state.resolved || snap.state.expired || amountMicro <= 0) {
      return { quote: null, error: null as string | null };
    }
    try {
      return { quote: quoteSwap(snap.account, direction, amountMicro), error: null };
    } catch (e) {
      return { quote: null, error: e instanceof Error ? e.message : String(e) };
    }
  }, [snap, direction, amountMicro]);

  const estimatedShares = liveQuote.quote ? liveQuote.quote.out / 1_000_000 : null;
  const minShares = liveQuote.quote ? minOutput(liveQuote.quote) / 1_000_000 : null;
  const feeUsdc = liveQuote.quote ? liveQuote.quote.fee / 1_000_000 : null;
  const avgEntry =
    estimatedShares && estimatedShares > 0 ? amountUsdc / estimatedShares : null;

  const lowSol = walletBalances !== null && walletBalances.sol < 0.002;
  const lowUsdc = walletBalances !== null && walletBalances.usdc < amountUsdc;

  const handleSelectPreset = (val: number) => {
    setAmountUsdc(val);
    setCustomInput(String(val));
    setTxError(null);
  };

  const handleCustomChange = (raw: string) => {
    setCustomInput(raw);
    const parsed = Number(raw);
    if (!Number.isNaN(parsed) && parsed > 0) {
      setAmountUsdc(parsed);
    } else {
      setAmountUsdc(0);
    }
    setTxError(null);
  };

  const handleCopyAddress = async () => {
    if (!walletPublicKey) return;
    await navigator.clipboard.writeText(walletPublicKey.toBase58());
    setCopiedAddr(true);
    window.setTimeout(() => setCopiedAddr(false), 1800);
  };

  const handleBuy = async () => {
    if (!client || !walletPublicKey || !snap || !liveQuote.quote || amountMicro <= 0) return;
    setSubmitting(true);
    setTxError(null);
    const marketPk = new PublicKey(config.market);
    const minOutMicro = minOutput(liveQuote.quote);
    try {
      const sig = await client.send.swap(marketPk, direction, amountMicro, minOutMicro);
      setReceipts((prev) => [
        {
          signature: sig,
          marketAddress: config.market,
          marketLabel: `${bundle.news.title.split(" ")[0]} · ${marketKey}`,
          direction,
          amountLabel: `${amountUsdc} mUSDC → ~${(liveQuote.quote!.out / 1_000_000).toFixed(2)} ${side.toUpperCase()}`,
          timestamp: Date.now(),
        },
        ...prev.slice(0, 4),
      ]);
      await Promise.all([onRefreshWallet(), onRefreshMarkets()]);
    } catch (err) {
      const decoded = await formatSolanaTxError(err, {
        connection: client.connection,
        client,
        owner: walletPublicKey,
        market: marketPk,
        direction,
        amountInMicro: amountMicro,
        minOutMicro,
      });
      setTxError(decoded);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSellSide = async (sellSide: Side, tokenUiBalance: number) => {
    if (!client || !walletPublicKey || !snap || tokenUiBalance <= 0) return;
    setSubmitting(true);
    setTxError(null);
    const marketPk = new PublicKey(config.market);
    const sellDir: SwapDirection = sellSide === "yes" ? "yesToUsdc" : "noToUsdc";
    const rawIn = Math.floor(tokenUiBalance * 1_000_000);
    try {
      const q = quoteSwap(snap.account, sellDir, rawIn);
      const minOutMicro = minOutput(q);
      const sig = await client.send.swap(marketPk, sellDir, rawIn, minOutMicro);
      setReceipts((prev) => [
        {
          signature: sig,
          marketAddress: config.market,
          marketLabel: `${bundle.news.title.split(" ")[0]} · ${marketKey}`,
          direction: sellDir,
          amountLabel: `${tokenUiBalance.toFixed(2)} ${sellSide.toUpperCase()} → ~${(q.out / 1_000_000).toFixed(2)} mUSDC`,
          timestamp: Date.now(),
        },
        ...prev.slice(0, 4),
      ]);
      await Promise.all([onRefreshWallet(), onRefreshMarkets()]);
    } catch (err) {
      const decoded = await formatSolanaTxError(err);
      setTxError(decoded);
    } finally {
      setSubmitting(false);
    }
  };

  const handleClaim = async () => {
    if (!client) return;
    setClaiming(true);
    setTxError(null);
    try {
      const sig = await client.send.claimWinnings(new PublicKey(config.market));
      setReceipts((prev) => [
        {
          signature: sig,
          marketAddress: config.market,
          marketLabel: `${bundle.news.title.split(" ")[0]} · ${marketKey}`,
          direction: "yesToUsdc",
          amountLabel: "Claimed winning payout",
          timestamp: Date.now(),
        },
        ...prev.slice(0, 4),
      ]);
      await Promise.all([onRefreshWallet(), onRefreshMarkets()]);
    } catch (err) {
      setTxError(await formatSolanaTxError(err));
    } finally {
      setClaiming(false);
    }
  };

  // Open markets first (soonest on top), then settled ones.
  const openAt = (b: (typeof marketsData)[string]) => new Date(b.news.at).getTime() - 60_000 > Date.now();
  const bundles = Object.entries(marketsData).sort(([, a], [, b]) => {
    if (openAt(a) !== openAt(b)) return openAt(a) ? -1 : 1;
    return new Date(a.news.at).getTime() - new Date(b.news.at).getTime();
  });

  const canBuy =
    Boolean(client) &&
    Boolean(snap) &&
    !expired &&
    !resolved &&
    Boolean(liveQuote.quote) &&
    amountMicro > 0 &&
    !lowUsdc &&
    !submitting;

  return (
    <div className="trade-view">
      {/* Compact Market Switcher Bar */}
      <div className="market-switcher-bar" role="tablist" aria-label="Markets">
        {bundles.map(([evId, b]) => {
          const keys = visibleKeys(b);
          const isGroupActive = keys.some((k) => b.markets[k]?.market === config.market);
          const open = openAt(b);
          return (
            <div key={evId} className={`switcher-group ${isGroupActive ? "active" : ""} ${open ? "" : "settled"}`}>
              {keys.length === 1 ? (
                <button
                  type="button"
                  role="tab"
                  aria-selected={isGroupActive}
                  className="switcher-main"
                  onClick={() => {
                    setTxError(null);
                    onSelectMarket(b.markets[keys[0]]!.market);
                  }}
                >
                  <span className={`switcher-dot ${open ? "open" : ""}`} />
                  {switcherLabel(evId)}
                </button>
              ) : (
                <>
                  <span className="switcher-label">
                    <span className="switcher-dot" />
                    {switcherLabel(evId)}
                  </span>
                  <div className="switcher-pills">
                    {keys.map((k) => {
                      const m = b.markets[k]!;
                      return (
                        <button
                          key={m.market}
                          type="button"
                          role="tab"
                          aria-selected={m.market === config.market}
                          className={`switcher-pill ${m.market === config.market ? "active" : ""}`}
                          onClick={() => {
                            setTxError(null);
                            onSelectMarket(m.market);
                          }}
                        >
                          {k}
                        </button>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* 2-Column Console */}
      <div className="trade-grid">
        {/* Left: Market Context & User Position */}
        <section className="trade-panel">
          <div className="market-top" style={{ marginBottom: 10 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span
                className={`status-badge ${resolved ? "resolved" : expired ? "closed" : "open"}`}
              >
                {resolved ? `Resolved: ${winner === "yes" ? labels.yes : labels.no}` : expired ? "Closed" : "Open"}
              </span>
              <span className="market-key-pill" title={copy.rule}>
                {copy.badge}
                <Info size={11} style={{ marginLeft: 5, opacity: 0.75 }} />
              </span>
            </div>

            <a
              className="solscan-link"
              href={solscanAccountUrl(config.market, "devnet")}
              target="_blank"
              rel="noreferrer"
            >
              <span>{shortAddr(config.market)}</span>
              <ExternalLink size={11} />
            </a>
          </div>

          <h1 className="trade-question">{copy.title}</h1>
          <p className="trade-sub">
            {bundle.news.title} · {formatUtcDateTime(bundle.news.at)} ·{" "}
            <span className="mono" style={{ color: expired ? "var(--warn-color)" : "var(--accent-solana)" }}>
              {formatCountdown(config.endTs, nowMs)}
            </span>
          </p>

          {/* Current Market Price */}
          <div className="price-box" style={{ marginTop: 14, marginBottom: 14 }}>
            <div className="price-header">
              <span>Current market price</span>
              <span className="mono">{snap ? "LIVE" : "SEED"}</span>
            </div>
            <div className="price-values">
              <span className="price-yes">{labels.yes} {formatUsdPrice(yesPrice)}</span>
              <span className="price-no">{labels.no} {formatUsdPrice(noPrice)}</span>
            </div>
            <div className="price-bar">
              <div
                className="price-bar-yes"
                style={{ width: `${Math.max(4, Math.min(96, yesPct))}%` }}
              />
            </div>
            <div className="price-footnote">
              <span>{config.liquidityMusdc} mUSDC pool</span>
              <span>Thin devnet liquidity</span>
            </div>
          </div>

          {/* Your Position */}
          <div className="position-box">
            <div className="position-header">
              <span>Your Burner Position</span>
              <button
                type="button"
                className="btn-icon-min"
                onClick={() => void Promise.all([onRefreshWallet(), onRefreshMarkets()])}
                title="Refresh position & prices"
              >
                <RefreshCw size={12} />
              </button>
            </div>

            <div className="position-grid">
              <div className="position-cell">
                <span className="position-side yes">{labels.yesShort} shares</span>
                <span className="mono position-val">{pos.yesBalance.toFixed(2)}</span>
                {!expired && !resolved && pos.yesBalance > 0.01 && (
                  <button
                    type="button"
                    className="btn-mini-exit"
                    disabled={submitting}
                    onClick={() => void handleSellSide("yes", pos.yesBalance)}
                  >
                    Sell all
                  </button>
                )}
              </div>

              <div className="position-cell">
                <span className="position-side no">{labels.noShort} shares</span>
                <span className="mono position-val">{pos.noBalance.toFixed(2)}</span>
                {!expired && !resolved && pos.noBalance > 0.01 && (
                  <button
                    type="button"
                    className="btn-mini-exit"
                    disabled={submitting}
                    onClick={() => void handleSellSide("no", pos.noBalance)}
                  >
                    Sell all
                  </button>
                )}
              </div>
            </div>

            {resolved && (
              <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className="btn-primary"
                  disabled={claiming}
                  onClick={() => void handleClaim()}
                >
                  {claiming ? "Claiming…" : "Claim winnings (1 mUSDC/share)"}
                </button>
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => onGoToProofs(eventId)}
                >
                  <span>View Proofs</span>
                  <ArrowRight size={14} />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Right: 1-Tap Order Ticket */}
        <section className="trade-panel">
          <div className="ticket-header">
            <h2 className="ticket-title">1-Tap Trade</h2>
            <span className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              Balance: {walletBalances ? `${walletBalances.usdc.toFixed(2)} mUSDC` : "…"}
            </span>
          </div>

          {/* Side Selector */}
          <div className="side-toggle" role="group" aria-label="Choose outcome">
            <button
              type="button"
              className={`side-btn yes ${side === "yes" ? "active" : ""}`}
              onClick={() => {
                setSide("yes");
                setTxError(null);
              }}
            >
              <span>{marketKey === "W" ? labels.yes : "BUY YES"}</span>
              <span className="mono">{formatUsdPrice(yesPrice)}</span>
            </button>
            <button
              type="button"
              className={`side-btn no ${side === "no" ? "active" : ""}`}
              onClick={() => {
                setSide("no");
                setTxError(null);
              }}
            >
              <span>{marketKey === "W" ? labels.no : "BUY NO"}</span>
              <span className="mono">{formatUsdPrice(noPrice)}</span>
            </button>
          </div>

          {/* Preset Amounts */}
          <div className="amount-row">
            {PRESET_AMOUNTS.map((val) => (
              <button
                key={val}
                type="button"
                className={`amount-chip ${amountUsdc === val ? "active" : ""}`}
                onClick={() => handleSelectPreset(val)}
              >
                {val} mUSDC
              </button>
            ))}
            <div className="amount-custom">
              <input
                type="number"
                min={1}
                step="1"
                value={customInput}
                onChange={(e) => handleCustomChange(e.target.value)}
                aria-label="Custom mUSDC amount"
              />
              <span>mUSDC</span>
            </div>
          </div>

          {/* Live Quote Breakdown */}
          <div className="quote-box">
            <div className="quote-row">
              <span>Est. shares</span>
              <span className="mono quote-strong">
                {estimatedShares !== null
                  ? `~${estimatedShares.toFixed(2)} ${side.toUpperCase()}`
                  : "—"}
              </span>
            </div>
            <div className="quote-row">
              <span>Avg price</span>
              <span className="mono">
                {avgEntry !== null ? `$${avgEntry.toFixed(3)}` : "—"}
              </span>
            </div>
            <div className="quote-row">
              <span>Fee (2%)</span>
              <span className="mono">
                {feeUsdc !== null ? `$${feeUsdc.toFixed(2)} mUSDC` : "—"}
              </span>
            </div>
            <div className="quote-row">
              <span>Min received (1%)</span>
              <span className="mono">
                {minShares !== null ? `${minShares.toFixed(2)} ${side.toUpperCase()}` : "—"}
              </span>
            </div>
          </div>

          {/* Low SOL Guard */}
          {lowSol && walletPublicKey && (
            <div className="sol-warning">
              <AlertTriangle size={15} style={{ flexShrink: 0, marginTop: 2 }} />
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, marginBottom: 6 }}>
                  {walletBalances?.sol.toFixed(3)} devnet SOL for gas — fund ~0.05 SOL to trade
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn-mini-sol"
                    onClick={() => void handleCopyAddress()}
                  >
                    {copiedAddr ? <Check size={11} /> : <Copy size={11} />}
                    <span>{copiedAddr ? "Copied" : "Copy address"}</span>
                  </button>
                  <a
                    className="btn-mini-sol"
                    href="https://faucet.solana.com"
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span>faucet.solana.com</span>
                    <ExternalLink size={11} />
                  </a>
                  <button
                    type="button"
                    className="btn-mini-sol"
                    onClick={() => void onRefreshWallet()}
                  >
                    <RefreshCw size={11} />
                    <span>Re-check</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {txError && (
            <div className="tx-error">
              <AlertTriangle size={14} style={{ flexShrink: 0, marginTop: 2 }} />
              <span>{txError}</span>
            </div>
          )}

          {/* Primary Execute CTA */}
          <button
            type="button"
            className={`btn-trade-exec ${side}`}
            disabled={!canBuy}
            onClick={() => void handleBuy()}
          >
            {submitting ? (
              <>
                <Loader2 size={15} className="spin" />
                <span>Sending to Solana Devnet…</span>
              </>
            ) : expired || resolved ? (
              <span>Market Closed</span>
            ) : lowUsdc ? (
              <span>Insufficient mUSDC (Reset wallet to refill)</span>
            ) : !snap ? (
              <span>Syncing devnet market…</span>
            ) : (
              <span>
                {marketKey === "W"
                  ? `Bet ${side === "yes" ? labels.yes : labels.no} · ${amountUsdc} mUSDC`
                  : `Buy ${side.toUpperCase()} · ${amountUsdc} mUSDC`}
              </span>
            )}
          </button>

          {/* Session Receipts */}
          {receipts.length > 0 && (
            <div className="receipts-list">
              {receipts.map((r) => (
                <div key={r.signature} className="receipt-item">
                  <CheckCircle2 size={14} color="#14F195" style={{ flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 12, fontWeight: 600 }}>{r.marketLabel}</div>
                    <div className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                      {r.amountLabel}
                    </div>
                  </div>
                  <a
                    className="solscan-link"
                    href={solscanTxUrl(r.signature, "devnet")}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <span>Tx</span>
                    <ExternalLink size={11} />
                  </a>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
