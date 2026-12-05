// Opens the markets of src/markets/plan.ts on the pm-AMM (DEVNET) for one scheduled news event.
// Markets already in data/markets.json for that event are kept; only missing keys are opened.
// Trading closes 1 minute before the news. Records the market addresses in data/markets.json.
// Usage: node src/cli/open-markets.ts <event-id> [liquidityPerMarketMusdc=200]

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { readJson, ROOT } from "../config.ts";
import type { NewsEvent } from "../resolve/resolve.ts";
import { balances, loadOrCreateKeypair, pmAmmClient } from "../markets/client.ts";
import { durationUntil, marketSpecs } from "../markets/plan.ts";

const eventId = process.argv[2] ?? "";
const liquidity = Number(process.argv[3] ?? 200);
const { events } = readJson<{ events: NewsEvent[] }>("data/events.json");
const news = events.find((e) => e.id === eventId);
if (!news) {
  console.error(`unknown event "${eventId}". Options: ${events.map((e) => e.id).join(", ")}`);
  process.exit(1);
}

const file = new URL("data/markets.json", ROOT);
type Entry = { cluster: string; news: NewsEvent; authority: string; openedAt: string; markets: Record<string, unknown> };
const registry: Record<string, Entry> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const existing = registry[eventId]?.markets ?? {};
const specs = marketSpecs(eventId, news.at).filter((s) => !(s.key in existing));
if (specs.length === 0) {
  console.error(`every market for ${eventId} already exists in data/markets.json`);
  process.exit(1);
}

const { keypair } = loadOrCreateKeypair();
const b = await balances(keypair);
console.log(`builder ${keypair.publicKey.toBase58()}: ${b.sol} SOL, ${b.musdc} mUSDC`);
if (b.sol < 0.05) throw new Error("not enough devnet SOL (need ~0.05 per market)");
if (b.musdc < liquidity * specs.length) throw new Error(`not enough mUSDC (need ${liquidity * specs.length})`);

const client = pmAmmClient(keypair);
const now = Math.floor(Date.now() / 1000);
for (const spec of specs) {
  const r = await client.send.createMarket({
    name: spec.name,
    durationSecs: durationUntil(spec.endTs, now),
    initialPriceBps: 5000,
    depositUsdc: liquidity,
  });
  existing[spec.key] = { ...spec, marketId: r.marketId, market: r.marketPda, createSignature: r.signature, liquidityMusdc: liquidity };
  console.log(`${spec.key}: ${r.marketPda} -> https://solscan.io/account/${r.marketPda}?cluster=devnet`);
}
registry[eventId] = registry[eventId]
  ? { ...registry[eventId], markets: existing }
  : { cluster: "devnet", news, authority: keypair.publicKey.toBase58(), openedAt: new Date().toISOString(), markets: existing };
writeFileSync(file, JSON.stringify(registry, null, 1));
console.log("saved data/markets.json");

// The web3 connection keeps sockets open: exit explicitly.
process.exit(0);
