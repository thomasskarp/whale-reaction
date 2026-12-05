import { test } from "node:test";
import assert from "node:assert/strict";
import {
  circularSwaps,
  knownLabel,
  neverSleeps,
  priorityTips,
  quickRoundTrips,
  shortHolds,
  tooManyTx,
} from "../src/filter/signals.ts";
import { evaluateWallet } from "../src/filter/botFilter.ts";
import { USDC_MINT } from "../src/types.ts";
import { buySol, CFG, DAY, HOUR, sellSol, T0, tx, WHALE, WINDOW_30D } from "./helpers.ts";

// A calm human: one buy per day at noon, sells 10 days later, sleeps every night.
function humanHistory() {
  const out = [];
  for (let d = 0; d < 30; d++) {
    out.push(buySol(T0 + d * DAY + 12 * HOUR, 100, 20_000));
    if (d >= 10) out.push(sellSol(T0 + d * DAY + 14 * HOUR, 100, 20_500));
  }
  return out;
}

test("1 known label: hit and miss", () => {
  assert.equal(knownLabel(["market_maker"], CFG).hit, true);
  assert.equal(knownLabel(["fund"], CFG).hit, false);
});

test("2 too many tx: hit and miss", () => {
  const many = Array.from({ length: 30 * 250 }, (_, i) => tx({ timestamp: T0 + i * 345 }));
  assert.equal(tooManyTx(many, WINDOW_30D, CFG).hit, true);
  assert.equal(tooManyTx(humanHistory(), WINDOW_30D, CFG).hit, false);
});

test("3 quick round trips: hit and miss", () => {
  const flips = [];
  for (let i = 0; i < 20; i++) {
    flips.push(buySol(T0 + i * HOUR, 10, 2_000));
    flips.push(sellSol(T0 + i * HOUR + 120, 10, 2_001));
  }
  assert.equal(quickRoundTrips(flips, CFG).hit, true);
  assert.equal(quickRoundTrips(humanHistory(), CFG).hit, false);
});

test("4 circular swaps: hit and miss", () => {
  const circ = Array.from({ length: 10 }, (_, i) =>
    tx({ timestamp: T0 + i * HOUR, swapRoute: ["SOL", "FAKE_MEME_MINT", "SOL"] }),
  );
  const normal = Array.from({ length: 10 }, (_, i) =>
    tx({ timestamp: T0 + i * HOUR, swapRoute: [USDC_MINT, "SOL"] }),
  );
  assert.equal(circularSwaps(circ, CFG).hit, true);
  assert.equal(circularSwaps(normal, CFG).hit, false);
});

test("5 priority tips on almost everything: hit and miss", () => {
  const tipped = Array.from({ length: 20 }, (_, i) => tx({ timestamp: T0 + i, tipLamports: 10_000 }));
  assert.equal(priorityTips(tipped, CFG).hit, true);
  assert.equal(priorityTips(humanHistory(), CFG).hit, false);
});

test("6 never sleeps: hit and miss", () => {
  const always = Array.from({ length: 30 * 24 }, (_, i) => tx({ timestamp: T0 + i * HOUR + 60 }));
  assert.equal(neverSleeps(always, WINDOW_30D, CFG).hit, true);
  assert.equal(neverSleeps(humanHistory(), WINDOW_30D, CFG).hit, false);
});

test("7 short holds: hit and miss", () => {
  const scalper = [];
  for (let d = 0; d < 30; d++) {
    scalper.push(buySol(T0 + d * DAY + 10 * HOUR, 10, 2_000));
    scalper.push(sellSol(T0 + d * DAY + 13 * HOUR, 10, 2_010));
  }
  assert.equal(shortHolds(scalper, WINDOW_30D, CFG).hit, true);
  assert.equal(shortHolds(humanHistory(), WINDOW_30D, CFG).hit, false);
});

test("evaluateWallet: a calm human passes, a labeled bot fails with the reason", () => {
  const human = evaluateWallet(WHALE, [], humanHistory(), WINDOW_30D, CFG);
  assert.equal(human.isBot, false, JSON.stringify(human.signals, null, 1));
  const bot = evaluateWallet(WHALE, ["mev"], humanHistory(), WINDOW_30D, CFG);
  assert.equal(bot.isBot, true);
  assert.match(bot.signals["1_known_label"]!.detail, /mev/);
});
