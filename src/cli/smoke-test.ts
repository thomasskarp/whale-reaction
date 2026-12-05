// Full cycle on DEVNET in ~6 minutes: create a 5-minute market, buy YES, wait,
// resolve YES, claim winnings. Proves the pm-AMM integration works end to end.
// Usage: node src/cli/smoke-test.ts

import { createRequire } from "node:module";
import { balances, loadOrCreateKeypair, pmAmmClient, web3 } from "../markets/client.ts";

const require = createRequire(import.meta.url);
const sdk = require("@pm-amm/sdk");

const { keypair } = loadOrCreateKeypair();
const client = pmAmmClient(keypair);
const log = (s: string) => console.log(`${new Date().toISOString().slice(11, 19)} ${s}`);

log(`start: ${JSON.stringify(await balances(keypair))}`);
const created = await client.send.createMarket({ name: "WhaleReact smoke test (devnet)", durationSecs: 400, initialPriceBps: 5000, depositUsdc: 20 });
const market = new web3.PublicKey(created.marketPda);
log(`market ${created.marketPda} -> ${sdk.solscanAccountUrl(created.marketPda)}`);

// Buy 5 mUSDC of YES with a loose minOutput (smoke test only).
const swapSig = await client.send.swap(market, "usdcToYes", 5_000_000, 1);
log(`bought YES -> ${sdk.solscanTxUrl(swapSig)}`);

const m = await client.fetchMarket(market);
const waitMs = (Number(m.endTs) + 5) * 1000 - Date.now();
log(`waiting ${Math.ceil(waitMs / 1000)}s for the market to expire...`);
await new Promise((r) => setTimeout(r, Math.max(0, waitMs)));

const resolveSig = await client.send.resolveMarket(market, "yes");
log(`resolved YES -> ${sdk.solscanTxUrl(resolveSig)}`);
const claimSig = await client.send.claimWinnings(market);
log(`claimed -> ${sdk.solscanTxUrl(claimSig)}`);
log(`end: ${JSON.stringify(await balances(keypair))}`);

// The web3 connection keeps sockets open: exit explicitly.
process.exit(0);
