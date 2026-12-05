import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { b58decode, b58encode } from "../src/perps/base58.ts";
import {
  CUSTODY,
  EVENT_IX_TAG,
  PERPS_PROGRAM,
  POSITION_DISCRIMINATOR,
  decodePosition,
  eventDecoder,
  eventDiscriminator,
  eventsFromTx,
  type IdlEvent,
  type PerpEvent,
  type RpcTx,
} from "../src/perps/jupiter.ts";
import { countPerps, longDelta } from "../src/count/perpsReaction.ts";
import { resolvePerps } from "../src/resolve/perps.ts";

const idl = JSON.parse(readFileSync(new URL("../data/jupiter-perps-idl.json", import.meta.url), "utf8")) as { events: IdlEvent[] };
const key = (n: number) => b58encode(Uint8Array.from({ length: 32 }, (_, i) => (i === 0 ? n : 7)));
const OWNER = key(1);
const OTHER = key(2);
const POS = key(3);

test("base58 round trip, leading zeros included", () => {
  const bytes = Uint8Array.from([0, 0, 1, 2, 255, 128]);
  assert.deepEqual(b58decode(b58encode(bytes)), bytes);
  assert.equal(b58encode(b58decode(PERPS_PROGRAM)), PERPS_PROGRAM);
});

test("decodePosition reads owner, side and size", () => {
  const d = Buffer.alloc(216);
  POSITION_DISCRIMINATOR.copy(d, 0);
  Buffer.from(b58decode(OWNER)).copy(d, 8);
  Buffer.from(b58decode(CUSTODY.SOL)).copy(d, 72);
  d.writeBigInt64LE(1_790_000_000n, 144);
  d[152] = 2;
  d.writeBigUInt64LE(150_000_000n, 153); // $150
  d.writeBigUInt64LE(2_500_000_000_000n, 161); // $2.5M
  const p = decodePosition(POS, d);
  assert.equal(p.owner, OWNER);
  assert.equal(p.custody, CUSTODY.SOL);
  assert.equal(p.side, "short");
  assert.equal(p.sizeUsd, 2_500_000);
  assert.equal(p.priceUsd, 150);
  assert.throws(() => decodePosition(POS, Buffer.alloc(216)));
});

// Encodes an event payload from the IDL layout (test-only Borsh writer).
function encodeEvent(name: string, values: Record<string, string | number | null>): Uint8Array {
  const ev = idl.events.find((e) => e.name === name)!;
  const parts: Buffer[] = [EVENT_IX_TAG, eventDiscriminator(name)];
  const write = (t: unknown, v: string | number | null) => {
    if (typeof t === "object" && t && "option" in t) {
      if (v === null || v === undefined) return parts.push(Buffer.from([0]));
      parts.push(Buffer.from([1]));
      return write((t as { option: unknown }).option, v);
    }
    if (t === "publicKey") return parts.push(Buffer.from(b58decode(String(v ?? key(9)))));
    if (t === "u8" || t === "bool") return parts.push(Buffer.from([Number(v ?? 0)]));
    const b = Buffer.alloc(8);
    if (t === "u64") b.writeBigUInt64LE(BigInt(v ?? 0));
    else b.writeBigInt64LE(BigInt(v ?? 0));
    parts.push(b);
  };
  for (const f of ev.fields) write(f.type, values[f.name] ?? null);
  return Buffer.concat(parts);
}

function fakeTx(sig: string, t: number, payloads: Uint8Array[], err: unknown = null): RpcTx {
  return {
    blockTime: t,
    transaction: { signatures: [sig], message: { accountKeys: [OWNER, PERPS_PROGRAM, "11111111111111111111111111111111"] } },
    meta: { err, innerInstructions: [{ instructions: payloads.map((p, i) => ({ programIdIndex: i === 0 ? 1 : 1, data: b58encode(p) })) }] },
  };
}

const decode = eventDecoder(idl.events);

test("eventsFromTx decodes increase, decrease and liquidation events", () => {
  const base = { positionKey: POS, positionCustody: CUSTODY.SOL, owner: OWNER };
  const tx = fakeTx("FAKE_SIG_1", 1000, [
    encodeEvent("InstantIncreasePositionEvent", { ...base, positionSide: 1, sizeUsdDelta: "500000000000", positionSizeUsd: "500000000000", price: "150000000" }),
    encodeEvent("DecreasePositionEvent", { ...base, positionSide: 1, sizeUsdDelta: "200000000000", positionSizeUsd: "300000000000", price: "151000000" }),
    encodeEvent("LiquidateFullPositionEvent", { ...base, positionSide: 2, positionSizeUsd: "900000000000", price: "160000000" }),
  ]);
  const evs = eventsFromTx(tx, decode);
  assert.deepEqual(evs.map((e) => [e.kind, e.side, e.sizeUsdDelta]), [
    ["increase", "long", 500_000],
    ["decrease", "long", 200_000],
    ["liquidation", "short", 900_000],
  ]);
  assert.equal(evs[0]!.owner, OWNER);
  assert.equal(eventsFromTx(fakeTx("FAKE_SIG_2", 1000, [encodeEvent("InstantIncreasePositionEvent", base)], { failed: 1 }), decode).length, 0);
});

function ev(p: Partial<PerpEvent>): PerpEvent {
  return {
    signature: "FAKE", timestamp: 100, kind: "increase", event: "InstantIncreasePositionEvent", owner: OWNER, positionKey: POS,
    custody: CUSTODY.SOL, side: "long", sizeUsdDelta: 0, positionSizeUsd: 0, priceUsd: 150, ...p,
  };
}

test("longDelta: long up, short up, long down, liquidation ignored", () => {
  assert.equal(longDelta(ev({ side: "long", kind: "increase", sizeUsdDelta: 10 })), 10);
  assert.equal(longDelta(ev({ side: "short", kind: "increase", sizeUsdDelta: 10 })), -10);
  assert.equal(longDelta(ev({ side: "long", kind: "decrease", sizeUsdDelta: 10 })), -10);
  assert.equal(longDelta(ev({ side: "short", kind: "decrease", sizeUsdDelta: 10 })), 10);
  assert.equal(longDelta(ev({ kind: "liquidation", sizeUsdDelta: 10 })), 0);
});

test("countPerps counts whales by head, not by dollars, and sums liquidations", () => {
  const W = { from: 0, to: 1000 };
  const r = countPerps({
    window: W,
    cohort: new Set([OWNER, OTHER, key(4)]),
    custodies: new Set([CUSTODY.SOL]),
    minNetChangeUsd: 10_000,
    events: [
      ev({ signature: "S1", owner: OWNER, side: "long", sizeUsdDelta: 5_000_000 }), // one huge whale goes long
      ev({ signature: "S2", owner: OTHER, side: "short", sizeUsdDelta: 50_000 }), // two small ones go short
      ev({ signature: "S3", owner: key(4), side: "long", kind: "decrease", sizeUsdDelta: 20_000 }),
      ev({ signature: "S4", owner: OTHER, kind: "liquidation", side: "long", sizeUsdDelta: 300_000 }),
      ev({ signature: "S5", owner: key(5), sizeUsdDelta: 9e9 }), // not in cohort
      ev({ signature: "S6", owner: OWNER, custody: CUSTODY.BTC, sizeUsdDelta: 9e9 }), // other market
      ev({ signature: "S7", owner: OWNER, timestamp: 5000, sizeUsdDelta: 9e9 }), // outside window
      ev({ signature: "S1", owner: OWNER, side: "long", sizeUsdDelta: 5_000_000 }), // duplicate
    ],
  });
  assert.equal(r.totals.whalesUp, 1);
  assert.equal(r.totals.whalesDown, 2);
  assert.equal(r.totals.liquidatedUsd, 300_000);
  assert.equal(r.totals.eventsCounted, 4);
  const p = resolvePerps({
    event: { id: "fake", title: "fake", at: "1970-01-01T00:00:00Z" }, window: W, cohortHash: "h", cohortSize: 3, rulesJson: "{}",
    markets: ["SOL"], moves: r.moves, items: r.items, totals: r.totals, price: { atNews: 150, windowEndAverage: 155 },
    baselineLiquidatedUsd: 250_000, now: new Date(0),
  });
  assert.deepEqual(p.outcomes, {
    A_more_whales_long: "NO",
    B_more_liquidations_than_day_before: "YES",
    C_price_up: "YES",
    W_whales_buy: "NO", // 1 whale buys, 2 sell: B wins even though the buyer moved more dollars
  });
  assert.match(p.items[0]!.explorer, /solscan\.io\/tx\/S1$/);
});

test("Pyth PriceUpdateV2 decoding checks the feed and scales by the exponent", async () => {
  const { decodePriceUpdateV2, PYTH_SOL_USD_FEED } = await import("../src/sources/pyth.ts");
  const d = Buffer.alloc(134);
  d[40] = 1; // Full verification: 1 byte
  Buffer.from(PYTH_SOL_USD_FEED, "hex").copy(d, 41);
  d.writeBigInt64LE(7_234_137_229n, 73);
  d.writeBigUInt64LE(4_241_771n, 81);
  d.writeInt32LE(-8, 89);
  d.writeBigInt64LE(1_796_000_000n, 93);
  const p = decodePriceUpdateV2(d);
  assert.ok(Math.abs(p.price - 72.34137229) < 1e-9);
  assert.equal(p.publishTime, 1_796_000_000);
  assert.throws(() => decodePriceUpdateV2(d, "00".repeat(32)));
});

test("market plan: names fit in 64 bytes, close 1 minute before the news, min duration", async () => {
  const { marketSpecs, durationUntil, eventLabel, sideFor } = await import("../src/markets/plan.ts");
  for (const id of ["fomc-2026-12-09", "nfp-2026-12-04", "cpi-2026-12-10", "imp-2026-12-17"]) {
    const specs = marketSpecs(id, "2026-12-09T19:00:00Z");
    assert.deepEqual(specs.map((s) => s.key), ["W"]);
    for (const s of specs) assert.ok(Buffer.byteLength(s.name) <= 64, s.name);
  }
  assert.equal(eventLabel("fomc-2026-12-09"), "Fed 12/09");
  const [a] = marketSpecs("fomc-2026-12-09", "2026-12-09T19:00:00Z");
  assert.equal(a!.endTs, Date.parse("2026-12-09T19:00:00Z") / 1000 - 60);
  assert.throws(() => durationUntil(1000, 900));
  assert.equal(durationUntil(1360, 1000), 360);
  assert.equal(sideFor("YES"), "yes");
});

test("whales buy vs sell: headcount first, dollars break a tie, nobody moving means sell", async () => {
  const { whalesBuy } = await import("../src/resolve/perps.ts");
  assert.equal(whalesBuy({ whalesUp: 9, whalesDown: 3, netLongChangeUsd: -1 }), "YES");
  assert.equal(whalesBuy({ whalesUp: 3, whalesDown: 7, netLongChangeUsd: 5e6 }), "NO");
  assert.equal(whalesBuy({ whalesUp: 4, whalesDown: 4, netLongChangeUsd: 20_000 }), "YES");
  assert.equal(whalesBuy({ whalesUp: 4, whalesDown: 4, netLongChangeUsd: -20_000 }), "NO");
  assert.equal(whalesBuy({ whalesUp: 0, whalesDown: 0, netLongChangeUsd: 0 }), "NO");
});
