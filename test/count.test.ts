import { test } from "node:test";
import assert from "node:assert/strict";
import { countFlows } from "../src/count/countFlows.ts";
import { resolveMarkets } from "../src/resolve/resolve.ts";
import { selectCohort, cohortHash } from "../src/cohort/selectCohort.ts";
import { evaluateWallet } from "../src/filter/botFilter.ts";
import { normalizeHeliusTx } from "../src/sources/helius.ts";
import { averagePrice, priceFn } from "../src/sources/pyth.ts";
import { USDC_MINT, WSOL_MINT } from "../src/types.ts";
import { buySol, CFG, EXCHANGE, HOUR, OUTSIDER, sellSol, T0, tx, WHALE, WHALE_B, WINDOW_30D, wrap } from "./helpers.ts";

const W = { from: T0, to: T0 + 24 * HOUR };
const price = () => 200;
const base = { window: W, cohort: new Set([WHALE, WHALE_B]), exchanges: new Set([EXCHANGE]), solPrice: price, minTradeUsd: 1 };

test("buys and sells of SOL against USDC are counted in USD", () => {
  const r = countFlows({ ...base, txs: [buySol(T0 + HOUR, 100, 20_000), sellSol(T0 + 2 * HOUR, 40, 8_000)] });
  assert.equal(r.totals.buyUsd, 20_000);
  assert.equal(r.totals.sellUsd, 8_000);
  assert.equal(r.totals.netBuyUsd, 12_000);
});

test("wrapping SOL into wSOL is not a trade", () => {
  const r = countFlows({ ...base, txs: [wrap(T0 + HOUR, 50)] });
  assert.equal(r.items.length, 0);
});

test("a buy paid partly with wSOL counts SOL+wSOL as one balance", () => {
  // Receives 10 wSOL and 0 native SOL, pays 2000 USDC: a buy of 10 SOL.
  const t = tx({ timestamp: T0 + HOUR, tokenDeltas: [{ mint: WSOL_MINT, amount: 10 }, { mint: USDC_MINT, amount: -2_000 }] });
  const r = countFlows({ ...base, txs: [t] });
  assert.equal(r.totals.buyUsd, 2_000);
});

test("paying only the fee is not a sale", () => {
  const t = tx({ timestamp: T0 + HOUR, feeLamports: 5_000, solDelta: -0.000005 });
  assert.equal(countFlows({ ...base, txs: [t] }).items.length, 0);
});

test("transfers between cohort wallets never count", () => {
  const t = tx({ timestamp: T0 + HOUR, solDelta: -500, transfersOut: [{ counterparty: WHALE_B, mint: "SOL", amount: 500 }] });
  assert.equal(countFlows({ ...base, txs: [t] }).items.length, 0);
});

test("a send to a known exchange counts as exchange flight", () => {
  const t = tx({
    timestamp: T0 + HOUR,
    solDelta: -1_000,
    tokenDeltas: [{ mint: USDC_MINT, amount: -50_000 }],
    transfersOut: [
      { counterparty: EXCHANGE, mint: "SOL", amount: 1_000 },
      { counterparty: EXCHANGE, mint: USDC_MINT, amount: 50_000 },
    ],
  });
  const r = countFlows({ ...base, txs: [t] });
  assert.equal(r.totals.exchangeSendUsd, 250_000);
  assert.equal(r.totals.buyUsd + r.totals.sellUsd, 0);
});

test("outside the window, outside the cohort or duplicated: ignored", () => {
  const dup = buySol(T0 + HOUR, 1, 200);
  const r = countFlows({
    ...base,
    txs: [buySol(T0 - 1, 1, 200), buySol(T0 + 25 * HOUR, 1, 200), buySol(T0 + HOUR, 1, 200, OUTSIDER), dup, dup],
  });
  assert.equal(r.items.length, 1);
});

test("resolution: A, B and C outcomes and explorer links", () => {
  const { items, totals } = countFlows({ ...base, txs: [buySol(T0 + HOUR, 100, 20_000)] });
  const b = resolveMarkets({
    event: { id: "fake", title: "fake news", at: new Date(T0 * 1000).toISOString() },
    window: W,
    cohortHash: cohortHash([WHALE, WHALE_B]),
    cohortSize: 2,
    rulesJson: "{}",
    items,
    totals,
    price: { atNews: 200, windowEndAverage: 190 },
    params: { exchangeInflowThresholdUsd: 10_000_000 },
    now: new Date(0),
  });
  assert.deepEqual(b.outcomes, { A_net_buy: "YES", B_exchange_flight: "NO", C_price_up: "NO" });
  assert.match(b.items[0]!.explorer, /^https:\/\/solscan\.io\/tx\//);
});

test("cohort: excludes entities, poor wallets and bots, keeps top by PnL, hash is order-free", () => {
  const verdicts = new Map([
    [WHALE, evaluateWallet(WHALE, [], [], WINDOW_30D, CFG)],
    [WHALE_B, evaluateWallet(WHALE_B, ["bot"], [], WINDOW_30D, CFG)],
    ["FAKE_RICH", evaluateWallet("FAKE_RICH", [], [], WINDOW_30D, CFG)],
  ]);
  const c = selectCohort(
    [
      { wallet: WHALE, pnl90dUsd: 5e6, balanceUsd: 2e6, labels: [], source: "test" },
      { wallet: WHALE_B, pnl90dUsd: 9e6, balanceUsd: 3e6, labels: ["bot"], source: "test" },
      { wallet: "FAKE_RICH", pnl90dUsd: 7e6, balanceUsd: 4e6, labels: [], source: "test" },
      { wallet: "FAKE_POOR", pnl90dUsd: 8e6, balanceUsd: 10, labels: [], source: "test" },
      { wallet: EXCHANGE, pnl90dUsd: 1e9, balanceUsd: 1e9, labels: ["exchange"], source: "test" },
    ],
    verdicts,
    { size: 200, minBalanceUsd: 1e6, excludedLabelCategories: ["exchange"] },
    new Date(0),
  );
  assert.deepEqual(c.wallets, ["FAKE_RICH", WHALE]);
  assert.equal(c.rejected.length, 3);
  assert.equal(c.hash, cohortHash([WHALE, "FAKE_RICH"]));
});

test("helius normalization: wallet's view, fee only if fee payer", () => {
  const n = normalizeHeliusTx(
    {
      signature: "FAKE_SIG_H",
      timestamp: T0,
      slot: 1,
      fee: 5_000,
      feePayer: WHALE,
      nativeTransfers: [{ fromUserAccount: WHALE, toUserAccount: EXCHANGE, amount: 2_000_000_000 }],
      tokenTransfers: [{ fromUserAccount: OUTSIDER, toUserAccount: WHALE, mint: USDC_MINT, tokenAmount: 300 }],
      accountData: [
        { account: WHALE, nativeBalanceChange: -2_000_005_000 },
        { account: "FAKE_ATA", nativeBalanceChange: 0, tokenBalanceChanges: [{ userAccount: WHALE, mint: USDC_MINT, rawTokenAmount: { tokenAmount: "300000000", decimals: 6 } }] },
      ],
    },
    WHALE,
  );
  assert.equal(n.feeLamports, 5_000);
  assert.ok(Math.abs(n.solDelta + 2.000005) < 1e-12);
  assert.deepEqual(n.tokenDeltas, [{ mint: USDC_MINT, amount: 300 }]);
  assert.deepEqual(n.transfersOut, [{ counterparty: EXCHANGE, mint: "SOL", amount: 2 }]);
  assert.equal(n.transfersIn.length, 1);
});

test("pyth helpers: last bar at or before, and window average", () => {
  const s: Array<[number, number]> = [[100, 10], [160, 20], [220, 30]];
  assert.equal(priceFn(s)(170), 20);
  assert.equal(priceFn(s)(100), 10);
  assert.equal(averagePrice(s, 100, 221), 20);
});
