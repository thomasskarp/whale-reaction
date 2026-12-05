// Vercel function: tops up a brand-new devnet burner with a little SOL for fees.
// The pm-AMM faucet gives mUSDC but no SOL, and without SOL a burner cannot sign.
// DEVNET ONLY. The gas wallet holds worthless devnet SOL; its secret lives in the
// GAS_WALLET_SECRET env var (JSON array of 64 numbers), never in the repo.
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";

const RPC = process.env.GAS_RPC_URL || "https://api.devnet.solana.com";
const TOP_UP_SOL = 0.01; // ~2,000 transactions worth of fees
const ONLY_BELOW_SOL = 0.003; // wallets that already have gas get nothing
const PER_IP_PER_HOUR = 5;

const hits = new Map(); // best-effort, per warm instance

function tooMany(ip) {
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < 3_600_000);
  if (recent.length >= PER_IP_PER_HOUR) return true;
  recent.push(now);
  hits.set(ip, recent);
  return false;
}

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const secret = process.env.GAS_WALLET_SECRET;
  if (!secret) return res.status(503).json({ error: "gas wallet not configured" });

  let owner;
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    owner = new PublicKey(body.wallet);
  } catch {
    return res.status(400).json({ error: "invalid wallet" });
  }

  const ip = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "unknown";
  if (tooMany(ip)) return res.status(429).json({ error: "too many requests, try again in an hour" });

  try {
    const connection = new Connection(RPC, "confirmed");
    const balance = await connection.getBalance(owner);
    if (balance >= ONLY_BELOW_SOL * LAMPORTS_PER_SOL) {
      return res.status(200).json({ ok: true, skipped: "wallet already has gas", sol: balance / LAMPORTS_PER_SOL });
    }
    const payer = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)));
    const tx = new Transaction().add(
      SystemProgram.transfer({
        fromPubkey: payer.publicKey,
        toPubkey: owner,
        lamports: Math.round(TOP_UP_SOL * LAMPORTS_PER_SOL),
      }),
    );
    const signature = await sendAndConfirmTransaction(connection, tx, [payer]);
    return res.status(200).json({ ok: true, signature, sol: TOP_UP_SOL });
  } catch (e) {
    return res.status(502).json({ error: `gas transfer failed: ${e instanceof Error ? e.message : String(e)}` });
  }
}
