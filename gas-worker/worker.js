// Cloudflare Worker: tops up a brand-new Whale Reaction devnet burner with a little
// SOL for fees. The pm-AMM faucet gives mUSDC but 0 SOL, and without SOL a burner
// cannot sign. DEVNET ONLY. No dependencies: raw JSON-RPC + WebCrypto Ed25519.
// Secret GAS_WALLET_SECRET: a devnet-only keypair made for this Worker (JSON array, 64 bytes).
// GET /address returns its public key and balance, so it can be topped up.

// api.devnet.solana.com blocks Cloudflare IPs; Tatum's public devnet gateway answers from Workers.
const RPCS = ["https://solana-devnet.gateway.tatum.io", "https://solana-devnet.api.onfinality.io/public", "https://api.devnet.solana.com"];
const TOP_UP_LAMPORTS = 10_000_000; // 0.01 SOL
const ONLY_BELOW_LAMPORTS = 3_000_000; // 0.003 SOL
const PER_IP_PER_HOUR = 5;
const ALLOWED = [/^https:\/\/reaccion-ballena\.vercel\.app$/, /^https:\/\/[a-z0-9-]+\.vercel\.app$/, /^http:\/\/localhost:\d+$/];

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

async function transfer(secret, to) {
  const { key, from } = await gasKey(secret);
  const { value } = await rpc("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const data = concat(Uint8Array.from([2, 0, 0, 0]), u64le(TOP_UP_LAMPORTS)); // SystemProgram::Transfer
  const message = concat(
    Uint8Array.from([1, 0, 1, 3]), from, to, new Uint8Array(32), b58decode(value.blockhash),
    Uint8Array.from([1, 2, 2, 0, 1, data.length]), data,
  );
  const sig = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, key, message));
  const signature = await rpc("sendTransaction", [b64(concat(Uint8Array.from([1]), sig, message)), { encoding: "base64", preflightCommitment: "confirmed" }]);
  for (let i = 0; i < 25; i++) {
    const st = (await rpc("getSignatureStatuses", [[signature]])).value[0];
    if (st?.err) throw new Error("transfer failed on-chain");
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) return signature;
    await new Promise((r) => setTimeout(r, 800));
  }
  return signature; // sent, not yet confirmed
}

function cors(origin) {
  const ok = origin && ALLOWED.some((re) => re.test(origin));
  return ok ? { "access-control-allow-origin": origin, "access-control-allow-methods": "POST, OPTIONS", "access-control-allow-headers": "content-type", vary: "origin" } : {};
}

export default {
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

    let to, wallet;
    try {
      wallet = (await req.json()).wallet;
      to = b58decode(String(wallet));
      if (to.length !== 32) throw new Error();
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
      const balance = await lamportsOf(wallet);
      if (balance >= ONLY_BELOW_LAMPORTS) return reply(200, { ok: true, skipped: "wallet already has gas", sol: balance / 1e9 });
      const signature = await transfer(env.GAS_WALLET_SECRET, to);
      return reply(200, { ok: true, signature, sol: TOP_UP_LAMPORTS / 1e9 });
    } catch (e) {
      return reply(502, { error: `gas transfer failed: ${e instanceof Error ? e.message : String(e)}` });
    }
  },
};
