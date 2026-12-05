import { Activity, ExternalLink } from "lucide-react";
import type { Connection } from "@solana/web3.js";
import { useRecentTrades } from "../hooks/useRecentTrades";
import { shortAddr } from "../lib/format";

const EVENT_SHORT: Record<string, string> = { nfp: "Jobs", fomc: "Fed", cpi: "CPI", imp: "Imports" };

function eventLabel(eventId: string): string {
  const m = eventId.match(/^([a-z]+)-\d{4}-(\d{2})-(\d{2})$/);
  return m ? `${EVENT_SHORT[m[1]] ?? m[1]} ${m[2]}/${m[3]}` : eventId;
}

function timeAgo(blockTime: number, nowMs: number): string {
  const s = Math.max(0, Math.floor(nowMs / 1000 - blockTime));
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86_400)}d ago`;
}

/** Live feed of the latest bets on every market, read straight from Solana devnet. */
export function RecentTrades({ connection }: { connection: Connection }) {
  const { trades, loading } = useRecentTrades(connection);
  const now = Date.now();

  return (
    <section className="feed">
      <div className="feed-head">
        <h2 className="feed-title">
          <Activity size={15} /> Recent trades
        </h2>
        <span className="feed-sub">Live from Solana devnet · every row is a transaction</span>
      </div>

      {loading && trades.length === 0 ? (
        <p className="feed-empty">Reading the latest bets from devnet…</p>
      ) : trades.length === 0 ? (
        <p className="feed-empty">No bets yet. Be the first: pick a side above.</p>
      ) : (
        <ul className="feed-list">
          {trades.map((t) => (
            <li key={t.signature} className="feed-row">
              <span className={`feed-side ${t.side}`}>{t.side === "yes" ? "A" : "B"}</span>
              <span className="feed-what">
                <strong>{t.action === "buy" ? "Bet" : "Sold"}</strong>{" "}
                {t.side === "yes" ? "whales buy SOL" : "whales sell SOL"}
                <span className="feed-event"> · {eventLabel(t.eventId)}</span>
              </span>
              <span className="feed-amount mono">{t.usdc.toFixed(2)} mUSDC</span>
              <span className="feed-wallet mono">{shortAddr(t.wallet)}</span>
              <span className="feed-time">{t.blockTime ? timeAgo(t.blockTime, now) : ""}</span>
              <a
                className="solscan-link"
                href={`https://solscan.io/tx/${t.signature}?cluster=devnet`}
                target="_blank"
                rel="noreferrer"
                aria-label="Transaction on Solscan"
              >
                <ExternalLink size={12} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
