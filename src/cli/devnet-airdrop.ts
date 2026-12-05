// Asks devnet for test SOL (requestAirdrop). Public airdrops are rate-limited: try once per RPC, no loops.
// Usage: node src/cli/devnet-airdrop.ts [amountSol=1]

import { loadOrCreateKeypair, web3 } from "../markets/client.ts";

const amount = Number(process.argv[2] ?? 1);
const { keypair } = loadOrCreateKeypair();
const key = process.env.HELIUS_API_KEY;
const rpcs: Array<[string, string]> = [
  ["public devnet", "https://api.devnet.solana.com"],
  ...(key ? [["helius devnet", `https://devnet.helius-rpc.com/?api-key=${key}`] as [string, string]] : []),
];
for (const [name, url] of rpcs) {
  try {
    const conn = new web3.Connection(url, "confirmed");
    const sig = await conn.requestAirdrop(keypair.publicKey, amount * 1e9);
    await conn.confirmTransaction(sig, "confirmed");
    console.log(`${name}: OK ${amount} SOL (${sig})`);
    break;
  } catch (e) {
    console.log(`${name}: failed (${String((e as Error).message).replace(/api-key=[^&\s]+/g, "api-key=***").slice(0, 160)})`);
  }
}
const conn = new web3.Connection("https://api.devnet.solana.com", "confirmed");
console.log(`balance: ${(await conn.getBalance(keypair.publicKey)) / 1e9} SOL`);

// The web3 connection keeps sockets open: exit explicitly.
process.exit(0);
