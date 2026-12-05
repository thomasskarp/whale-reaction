// Creates (once) the devnet builder wallet, asks the pm-AMM faucet for test funds
// and prints balances. Devnet only: nothing here has real value.
// Usage: node src/cli/devnet-wallet.ts [--faucet]

import { balances, keypairPath, loadOrCreateKeypair, requestFaucet } from "../markets/client.ts";

const { keypair, created } = loadOrCreateKeypair();
const pub = keypair.publicKey.toBase58();
console.log(`devnet builder wallet: ${pub} (${created ? "created" : "existing"}, file ${keypairPath()})`);
if (process.argv.includes("--faucet")) console.log(`faucet: ${await requestFaucet(pub)}`);
const b = await balances(keypair);
console.log(`balances: ${b.sol} SOL, ${b.musdc} mUSDC`);
console.log(`explorer: https://solscan.io/account/${pub}?cluster=devnet`);

// The web3 connection keeps sockets open: exit explicitly.
process.exit(0);
