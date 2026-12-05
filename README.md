# Whale Reaction 🐋 (Reacción Ballena)

**Bet on how Solana whales react to big news. The blockchain is the referee: no oracle.**

Live app (Solana devnet, test money): https://reaccion-ballena.vercel.app

Built for the Solana **Perps & Prediction Markets** hackathon (December 2026), on **PREDICT's pm-AMM**.

---

## In 30 seconds

- Before a big scheduled news event (Fed decision, US jobs report, inflation), **one market** opens.
- It has **two opposite answers:**
  - **A. The whales buy SOL.**
  - **B. The whales sell SOL.**
- The **whales** are the **153 largest Jupiter Perps traders** (each with more than US$100k open), frozen in a public list.
- 24 hours after the news, we count what they did **on-chain**. The side with more whales wins.

## What you bet on, and what you don't

| ✅ You bet on | ❌ You don't bet on |
|---|---|
| **What the whales do:** more of them add SOL exposure (buy) or cut it (sell) | The SOL price going up or down |
| One clear rule, published before the market opens | Anyone's opinion, a vote, or a committee |
| A result anyone can recount from public data | A number typed in by an admin or an oracle |

**Buy** = open or grow a long, or close a short. **Sell** = the opposite. Ties are decided by the net dollar change. If no whale moves, **B** wins.

## Why it's different

1. **No oracle, no referee.** Most prediction markets need someone to say who won. Here, the answer is already on Solana: every Jupiter Perps position change is a public on-chain event.
2. **Verifiable for free.** Every counted move links to Solscan. Anyone can rerun the count with one command (below) and get the same result.
3. **Rules frozen in advance.** The whale list and the rules each have a SHA-256 fingerprint stored in every proof, so nobody can change them after the fact.
4. **All on Solana.** Perps (Jupiter), prices (Pyth) and the market (pm-AMM) live on the same chain. The whole loop closes on-chain.
5. **We measured before building.** The richest wallets barely trade (3 of 167 traded SOL in 30 days). Perps traders do (141 of 155). So we picked perps whales.

## Proven on past events

| News | Bought | Sold | Winner |
|---|---|---|---|
| Fed decision, Oct 28 2026 | 3 | 7 | **B · whales sold** |
| US jobs report, Nov 6 2026 | 9 | 3 | **A · whales bought** |

Full proofs, with every move and its Solscan link: [`proofs/`](proofs/).

**Live during judging:** Fed (Dec 9), CPI (Dec 10) and imports (Dec 17) markets are open on devnet. See [`data/markets.json`](data/markets.json).

## Verify it yourself

Requires Node 24+ and a Solana RPC key (for example a free Helius key).

```bash
npm install
npm run check                                   # typecheck + 27 tests
HELIUS_API_KEY=... node src/cli/perps-backtest.ts fomc-2026-10-28
```

It reads the whales' Jupiter Perps history from mainnet, decodes the events with the program's on-chain IDL, and writes the same proof as in `proofs/`.

## Honest limits

- **Small sample.** Only 15 to 40 whales move per event, so 3 or 4 coordinated wallets could tip the result.
- **Leveraged traders.** These are the largest perps traders, not the richest holders.
- **Settlement runs a public script.** The data is on-chain and anyone can rerun the script, but we trigger it. A fully on-chain resolver is the next step.
- **Devnet only.** Test money, no real value.

## Repo layout

```
web/            the app (React + Vite): markets, trading with a burner wallet, proofs
gas-worker/     Cloudflare Worker that gives new burner wallets a little devnet SOL for fees
src/            the engine: cohort, Jupiter Perps decoder, counter, resolution, markets
test/           unit tests
config/         every rule and threshold (cohort.json)
data/           news events, frozen whale list, market addresses
proofs/         one proof per news event
```

Built with PREDICT pm-AMM (MIT), Jupiter Perps (IDL read from chain), Pyth and Helius.

## License

MIT
