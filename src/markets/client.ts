// pm-AMM client on DEVNET, signing with the builder keypair.
// The keypair is devnet-only test money and lives OUTSIDE the repo
// (default ~/.config/reaccion-ballena/devnet-builder.json).
// @anchor-lang/core is CommonJS, so the SDK is loaded with require().

import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;
const web3: Any = require("@solana/web3.js");
const anchor: Any = require("@anchor-lang/core");
const sdk: Any = require("@pm-amm/sdk");

export const PM_AMM_PROGRAM = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
export const DEVNET_MUSDC = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

export function keypairPath(): string {
  return process.env.RB_DEVNET_KEYPAIR ?? join(homedir(), ".config", "reaccion-ballena", "devnet-builder.json");
}

/** Loads the devnet builder keypair, creating it the first time. */
export function loadOrCreateKeypair(): { keypair: Any; created: boolean } {
  const p = keypairPath();
  if (existsSync(p)) {
    return { keypair: web3.Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(p, "utf8")))), created: false };
  }
  const kp = web3.Keypair.generate();
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  return { keypair: kp, created: true };
}

/** Devnet RPC: Helius devnet if a key is present (public devnet RPC is rate-limited). */
export function devnetConnection(): Any {
  const key = process.env.HELIUS_API_KEY;
  const url = key ? `https://devnet.helius-rpc.com/?api-key=${key}` : "https://api.devnet.solana.com";
  return new web3.Connection(url, "confirmed");
}

export function pmAmmClient(keypair: Any): Any {
  const provider = new anchor.AnchorProvider(devnetConnection(), new anchor.Wallet(keypair), { commitment: "confirmed" });
  return sdk.PmAmmClient.fromProvider(provider, new web3.PublicKey(PM_AMM_PROGRAM), new web3.PublicKey(DEVNET_MUSDC));
}

export async function balances(keypair: Any): Promise<{ sol: number; musdc: number }> {
  const conn = devnetConnection();
  const sol = (await conn.getBalance(keypair.publicKey)) / 1e9;
  const accs = await conn.getParsedTokenAccountsByOwner(keypair.publicKey, { mint: new web3.PublicKey(DEVNET_MUSDC) });
  const musdc = accs.value.reduce((a: number, x: Any) => a + Number(x.account.data.parsed.info.tokenAmount.uiAmount ?? 0), 0);
  return { sol, musdc };
}

export async function requestFaucet(pubkey: string): Promise<string> {
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: pubkey }),
  });
  return `${res.status} ${(await res.text()).slice(0, 200)}`;
}

export { web3, sdk };
