// Resolves the devnet markets of one event from its proof bundle (proofs/perps-<event>.json).
// The outcome comes only from the proof: the script cannot pick a side by hand.
// Usage: node src/cli/resolve-markets.ts <event-id>

import { readFileSync, writeFileSync } from "node:fs";
import { readJson, ROOT } from "../config.ts";
import type { PerpsProof } from "../resolve/perps.ts";
import { loadOrCreateKeypair, pmAmmClient, web3 } from "../markets/client.ts";
import { sideFor, type MarketSpec } from "../markets/plan.ts";

const eventId = process.argv[2] ?? "";
const file = new URL("data/markets.json", ROOT);
const registry = JSON.parse(readFileSync(file, "utf8")) as Record<
  string,
  { markets: Record<string, MarketSpec & { market: string; resolveSignature?: string; resolvedSide?: string }> }
>;
const entry = registry[eventId];
if (!entry) throw new Error(`no markets for ${eventId} in data/markets.json`);
const proof = readJson<PerpsProof>(`proofs/perps-${eventId}.json`);

const { keypair } = loadOrCreateKeypair();
const client = pmAmmClient(keypair);
const now = Math.floor(Date.now() / 1000);
for (const m of Object.values(entry.markets)) {
  if (m.resolveSignature) {
    console.log(`${m.key}: already resolved ${m.resolvedSide}`);
    continue;
  }
  if (now < m.endTs) throw new Error(`${m.key}: market still open until ${new Date(m.endTs * 1000).toISOString()}`);
  const outcome = proof.outcomes[m.outcome];
  // A missing outcome must never fall through to "no": stop instead.
  if (outcome !== "YES" && outcome !== "NO") throw new Error(`${m.key}: proof has no outcome "${m.outcome}" (regenerate it)`);
  const side = sideFor(outcome);
  const sig = await client.send.resolveMarket(new web3.PublicKey(m.market), side);
  m.resolveSignature = sig;
  m.resolvedSide = side;
  console.log(`${m.key}: resolved ${side.toUpperCase()} -> https://solscan.io/tx/${sig}?cluster=devnet`);
}
writeFileSync(file, JSON.stringify(registry, null, 1));

// The web3 connection keeps sockets open: exit explicitly.
process.exit(0);
