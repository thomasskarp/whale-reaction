# Whale Reaction (`Reacción Ballena`)

On-chain Solana Perps prediction markets on how the **153 largest Jupiter Perps SOL whales** react around scheduled macro releases (US Jobs, FOMC), built on **PREDICT pm-AMM** (Solana Devnet).

## Repository Structure

- `data/` — Scheduled events (`events.json`), live devnet market addresses (`markets.json`), frozen 153-whale cohort (`perps-cohort-frozen.json`), candidate pool, and Jupiter Perps IDL.
- `proofs/` — Backtest and resolved event proofs (`perps-*.json`) with per-whale deltas and Solscan transaction links.
- `web/` — Vite + React + TypeScript frontend (`@pm-amm/sdk` + auto-funded devnet burner wallet + WebGL2 ambient ocean).

## Local Development

```bash
cd web
npm install
npm run dev
```

`npm run dev` and `npm run build` run `scripts/sync-data.mjs` to sync `data/` and `proofs/` into the frontend build automatically.

## Deploy on Vercel

Both repository-root deployments (via root `vercel.json`) and `web/` subdirectory deployments (via `web/vercel.json`) are preconfigured:
- **Install:** `cd web && npm install`
- **Build:** `cd web && npm run build`
- **Output:** `web/dist`

> **Devnet only:** Uses play-money `mUSDC` and browser burner wallets with zero real value.
