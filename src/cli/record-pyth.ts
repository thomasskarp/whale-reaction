// Reads the Pyth SOL/USD account on Solana (mainnet) and appends the reading to
// data/pyth-readings.json, tagged with an event id. Market C (live) uses these
// readings: one at the news time and one at the window end.
// Usage: node src/cli/record-pyth.ts <event-id> <label: news|end>

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { ROOT } from "../config.ts";
import { SolanaRpc } from "../perps/rpc.ts";
import { PYTH_SOL_USD_ACCOUNT, decodePriceUpdateV2 } from "../sources/pyth.ts";

const [eventId, label] = process.argv.slice(2);
if (!eventId || !label) throw new Error("usage: record-pyth.ts <event-id> <news|end>");

type AccountInfo = { context: { slot: number }; value: { data: [string, string] } | null };
const params = [PYTH_SOL_USD_ACCOUNT, { encoding: "base64" }];
let r: AccountInfo;
let via = "helius";
try {
  r = await new SolanaRpc(process.env.HELIUS_API_KEY ?? "").call<AccountInfo>("getAccountInfo", params);
} catch {
  // Fallback (e.g. Infisical down): public mainnet RPC, no key needed.
  via = "public mainnet RPC";
  const res = await fetch("https://api.mainnet-beta.solana.com", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getAccountInfo", params }),
  });
  r = ((await res.json()) as { result: AccountInfo }).result;
}
if (!r.value) throw new Error("Pyth account not found");
const p = decodePriceUpdateV2(Buffer.from(r.value.data[0], "base64"));

const file = new URL("data/pyth-readings.json", ROOT);
const all: Record<string, unknown[]> = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
const reading = {
  label,
  readAt: new Date().toISOString(),
  slot: r.context.slot,
  account: PYTH_SOL_USD_ACCOUNT,
  price: p.price,
  conf: p.conf,
  publishTime: new Date(p.publishTime * 1000).toISOString(),
  via,
};
(all[eventId] ??= []).push(reading);
writeFileSync(file, JSON.stringify(all, null, 1));
console.log(JSON.stringify(reading));
process.exit(0);
