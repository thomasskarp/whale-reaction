# Whale Reaction — Frontend (`web/`)

On-chain Solana Perps prediction market frontend built on **PREDICT pm-AMM** (Solana Devnet).

## Local Development

```bash
npm install
npm run dev
```

`npm run dev` and `npm run build` automatically run `scripts/sync-data.mjs`, which copies `../data/` and `../proofs/` (when present in the parent repository) into `src/repo-data/` so updating markets or proof JSONs requires no code edits.

## Production Build & Cloudflare Pages

- **Root directory:** `web`
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Node version:** `20` or `22`

> **Devnet only:** Uses auto-funded browser burner wallets with test `mUSDC` (no real monetary value).
