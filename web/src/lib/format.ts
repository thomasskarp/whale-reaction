export function shortAddr(addr: string, head = 4, tail = 4): string {
  if (addr.length <= head + tail + 2) return addr;
  return `${addr.slice(0, head)}…${addr.slice(-tail)}`;
}

export function solscanAccountUrl(address: string, cluster: "devnet" | "mainnet" = "devnet"): string {
  return cluster === "devnet"
    ? `https://solscan.io/account/${address}?cluster=devnet`
    : `https://solscan.io/account/${address}`;
}

export function formatUtcDateTime(iso: string): string {
  const d = new Date(iso);
  return (
    new Intl.DateTimeFormat("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
      timeZone: "UTC",
    }).format(d) + " UTC"
  );
}

export function formatLocalDateTime(iso: string): string {
  const d = new Date(iso);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export function formatCountdown(endTsSeconds: number, nowMs: number): string {
  const diff = Math.floor(endTsSeconds - nowMs / 1000);
  if (diff <= 0) return "Betting closed";
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const mins = Math.floor((diff % 3600) / 60);
  const secs = diff % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m ${secs}s`;
  if (hours > 0) return `${hours}h ${mins}m ${secs}s`;
  return `${mins}m ${secs}s`;
}

export function formatUsdPrice(price01: number): string {
  return `$${price01.toFixed(2)}`;
}
