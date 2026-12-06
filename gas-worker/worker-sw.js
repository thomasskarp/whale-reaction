// Cloudflare Worker: tops up a brand-new Whale Reaction devnet burner with a little
// SOL for fees and 50 mUSDC to bet with. The pm-AMM faucet gives mUSDC but 0 SOL, and without SOL a burner
// cannot sign. DEVNET ONLY. No dependencies: raw JSON-RPC + WebCrypto Ed25519.
// Secret GAS_WALLET_SECRET: a devnet-only keypair made for this Worker (JSON array, 64 bytes).
// GET /address returns its public key and balance, so it can be topped up.

// api.devnet.solana.com blocks Cloudflare IPs; Tatum's public devnet gateway answers from Workers.
const RPCS = ["https://solana-devnet.gateway.tatum.io", "https://solana-devnet.api.onfinality.io/public", "https://api.devnet.solana.com"];
const TOP_UP_LAMPORTS = 10_000_000; // 0.01 SOL
const ONLY_BELOW_LAMPORTS = 3_000_000; // 0.003 SOL
const PER_IP_PER_HOUR = 5;
// mUSDC (pm-AMM devnet test dollars, classic SPL token, 6 decimals). The pm-AMM faucet has a
// daily cap, so new burners also get a few mUSDC from this wallet's own stock.
const MUSDC_MINT = "3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ";
const MUSDC_DECIMALS = 6;
const MUSDC_GIFT = 50_000_000n; // 50 mUSDC
const MUSDC_ONLY_BELOW = 10_000_000n; // wallets with 10+ mUSDC get none
const GAS_MUSDC_ATA = "5zdexb2tXv4Gm8WHfUVEygk4VUr53vsmWGWwnZUn91Y7"; // this wallet's mUSDC account
const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const ATA_PROGRAM = "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL";
const ALLOWED = [/^https:\/\/whalereact\.dev\.ar$/, /^https:\/\/reaccion-ballena\.vercel\.app$/, /^https:\/\/[a-z0-9-]+\.vercel\.app$/, /^http:\/\/localhost:\d+$/];

const hits = new Map();

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58decode(s) {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error("bad base58");
    n = n * 58n + BigInt(i);
  }
  const out = [];
  while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const c of s) { if (c === "1") out.unshift(0); else break; }
  return Uint8Array.from(out);
}
function b58encode(bytes) {
  let n = 0n;
  for (const b of bytes) n = n * 256n + BigInt(b);
  let s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b === 0) s = "1" + s; else break; }
  return s;
}
const u64le = (v) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(v), true); return b; };
const concat = (...parts) => { const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const b64 = (bytes) => btoa(String.fromCharCode(...bytes));

/** Lamports of an account (getBalance is paid-only on Tatum's free gateway; getAccountInfo is not). */
async function lamportsOf(address) {
  const { value } = await rpc("getAccountInfo", [address, { commitment: "confirmed", encoding: "base64", dataSlice: { offset: 0, length: 0 } }]);
  return value ? value.lamports : 0;
}

/** Raw mUSDC units in a token account (0 if it does not exist yet). */
async function tokenUnitsOf(address) {
  const { value } = await rpc("getAccountInfo", [address, { commitment: "confirmed", encoding: "base64" }]);
  if (!value) return 0n;
  const data = Uint8Array.from(atob(value.data[0]), (c) => c.charCodeAt(0));
  return data.length >= 72 ? new DataView(data.buffer).getBigUint64(64, true) : 0n;
}

async function rpc(method, params) {
  let last;
  for (const url of RPCS) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
      const j = await r.json();
      if (j.error) throw new Error(`${method}: ${j.error.message}`);
      if (!("result" in j)) throw new Error(`${method}: unexpected reply ${JSON.stringify(j).slice(0, 80)}`);
      return j.result;
    } catch (e) {
      last = e;
      if (method === "sendTransaction" && !/blocked|429|fetch|Unexpected/i.test(String(e))) throw e; // real tx error: don't resend
    }
  }
  throw last;
}

const PKCS8_PREFIX = Uint8Array.from([0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20]);

/** The gas keypair from the GAS_WALLET_SECRET secret (JSON array of 64 bytes: seed + public key). */
async function gasKey(secret) {
  const kp = Uint8Array.from(JSON.parse(secret));
  const key = await crypto.subtle.importKey("pkcs8", concat(PKCS8_PREFIX, kp.slice(0, 32)), { name: "Ed25519" }, false, ["sign"]);
  return { key, from: kp.slice(32, 64) };
}

/**
 * One transaction: SOL for fees (if sol) and/or 50 mUSDC (if usdcAta). The recipient's mUSDC
 * account comes from the browser, but the Associated Token program checks it is the real one
 * for (wallet, mUSDC) before anything is sent to it.
 */
async function topUp(secret, to, { sol, usdcAta }) {
  const { key, from } = await gasKey(secret);
  const { value } = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const zero = new Uint8Array(32);
  // accounts: 0 payer (signer, w) | 1 wallet (w) | 2 wallet mUSDC (w) | 3 our mUSDC (w)
  //           4 mint | 5 system | 6 token program | 7 ATA program  (read-only)
  const keys = usdcAta
    ? [from, to, b58decode(usdcAta), b58decode(GAS_MUSDC_ATA), b58decode(MUSDC_MINT), zero, b58decode(TOKEN_PROGRAM), b58decode(ATA_PROGRAM)]
    : [from, to, zero];
  const ix = [];
  if (sol) ix.push(concat(Uint8Array.from([5, 2, 0, 1, 12, 2, 0, 0, 0]), u64le(TOP_UP_LAMPORTS)));
  if (usdcAta) {
    ix.push(Uint8Array.from([7, 6, 0, 2, 1, 4, 5, 6, 1, 1])); // CreateIdempotent
    ix.push(concat(Uint8Array.from([6, 4, 3, 4, 2, 0, 10, 12]), u64le(MUSDC_GIFT), Uint8Array.from([MUSDC_DECIMALS]))); // TransferChecked
  }
  if (!usdcAta) ix[0][0] = 2; // system program index in the short account list
  const header = usdcAta ? [1, 0, 4] : [1, 0, 1];
  const message = concat(
    Uint8Array.from([...header, keys.length]), ...keys, b58decode(value.blockhash),
    Uint8Array.from([ix.length]), ...ix,
  );
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, key, message));
  const signature = await rpc("sendTransaction", [b64(concat(Uint8Array.from([1]), sig, message)), { encoding: "base64", preflightCommitment: "confirmed" }]);
  // Wait for confirmation; free RPCs rate-limit polling, so a failed poll is not a failed top-up.
  for (let i = 0; i < 12; i++) {
    await new Promise((r) => setTimeout(r, 1500));
    let st;
    try { st = (await rpc("getSignatureStatuses", [[signature]])).value[0]; } catch { continue; }
    if (st?.err) throw new Error("top-up failed on-chain");
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return signature;
  }
  return signature; // sent; the browser re-reads balances anyway
}

function cors(origin) {
  const ok = origin && ALLOWED.some((re) => re.test(origin));
  return ok ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", vary: "origin" } : {};
}

const worker = {
  async fetch(req, env) {
    const origin = req.headers.get("origin");
    const headers = { "content-type": "application/json", ...cors(origin) };
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (!env.GAS_WALLET_SECRET) return reply(503, { error: "gas wallet not configured" });
    if (req.method === "GET" && new URL(req.url).pathname === "/address") {
      const { from } = await gasKey(env.GAS_WALLET_SECRET);
      const address = b58encode(from);
      return reply(200, { address, sol: (await lamportsOf(address)) / 1e9 });
    }
    if (req.method !== "POST") return reply(405, { error: "POST only" });

    let to, wallet, usdcAta;
    try {
      const body = await req.json();
      wallet = String(body.wallet);
      to = b58decode(wallet);
      if (to.length !== 32) throw new Error();
      if (body.usdcAta != null) {
        usdcAta = String(body.usdcAta);
        if (b58decode(usdcAta).length !== 32) throw new Error();
      }
    } catch {
      return reply(400, { error: "invalid wallet" });
    }

    const ip = req.headers.get("cf-connecting-ip") || "unknown";
    const now = Date.now();
    const recent = (hits.get(ip) || []).filter((t) => now - t < 3_600_000);
    if (recent.length >= PER_IP_PER_HOUR) return reply(429, { error: "too many requests, try again in an hour" });
    recent.push(now);
    hits.set(ip, recent);

    try {
      const needSol = (await lamportsOf(wallet)) < ONLY_BELOW_LAMPORTS;
      const needUsdc = usdcAta ? (await tokenUnitsOf(usdcAta)) < MUSDC_ONLY_BELOW : false;
      if (!needSol && !needUsdc) return reply(200, { ok: true, skipped: "wallet already funded" });
      const signature = await topUp(env.GAS_WALLET_SECRET, to, { sol: needSol, usdcAta: needUsdc ? usdcAta : null });
      return reply(200, {
        ok: true,
        signature,
        sol: needSol ? TOP_UP_LAMPORTS / 1e9 : 0,
        usdc: needUsdc ? Number(MUSDC_GIFT) / 10 ** MUSDC_DECIMALS : 0,
      });
    } catch (e) {
      return reply(502, { error: `top-up failed: ${e instanceof Error ? e.message : String(e)}` });
    }
  },
};

addEventListener("fetch", (event) => {
  event.respondWith(worker.fetch(event.request, { GAS_WALLET_SECRET: typeof GAS_WALLET_SECRET === "string" ? GAS_WALLET_SECRET : undefined }));
});
