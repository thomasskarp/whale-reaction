// Jupiter Perps: decode Position accounts and the Anchor events the program
// emits (emit_cpi) when a position is increased, decreased or liquidated.
// Layouts come from the IDL the program stores on-chain
// (account 38GK1i4cQPAxqrbfKX4RRMNfXpKRn5PgLFHVJeXm1C8Y), saved in data/jupiter-perps-idl.json.

import { createHash } from "node:crypto";
import { b58decode, b58encode } from "./base58.ts";

export const PERPS_PROGRAM = "PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu";
export const CUSTODY = {
  SOL: "7xS2gz2bTp3fwCC7knJvUWTEU9Tycczu6VhJYKgi1wdz",
  BTC: "5Pv3gM9JrFFH883SWAhvJC9RPYmo8UNxuFtv5bMMALkm",
  ETH: "AQCGyheWPLeo6Qp9WpYS9m3Qj479t7R636N9ey1rEjEn",
} as const;

export type Side = "long" | "short";
const sideOf = (b: number): Side | null => (b === 1 ? "long" : b === 2 ? "short" : null);

const USD = 1e6; // USD amounts carry 6 decimals

export const POSITION_DISCRIMINATOR = createHash("sha256").update("account:Position").digest().subarray(0, 8);
export const POSITION_SIZE = 216;

export interface Position {
  address: string;
  owner: string;
  custody: string;
  collateralCustody: string;
  openTime: number;
  updateTime: number;
  side: Side | null;
  priceUsd: number;
  sizeUsd: number;
  collateralUsd: number;
}

/** Decodes a Position account (Anchor layout, 8-byte discriminator first). */
export function decodePosition(address: string, data: Uint8Array): Position {
  const d = Buffer.from(data);
  if (!d.subarray(0, 8).equals(POSITION_DISCRIMINATOR)) throw new Error("not a Position account");
  return {
    address,
    owner: b58encode(d.subarray(8, 40)),
    custody: b58encode(d.subarray(72, 104)),
    collateralCustody: b58encode(d.subarray(104, 136)),
    openTime: Number(d.readBigInt64LE(136)),
    updateTime: Number(d.readBigInt64LE(144)),
    side: sideOf(d[152]!),
    priceUsd: Number(d.readBigUInt64LE(153)) / USD,
    sizeUsd: Number(d.readBigUInt64LE(161)) / USD,
    collateralUsd: Number(d.readBigUInt64LE(169)) / USD,
  };
}

// ---------- events ----------

export const EVENT_IX_TAG = Buffer.from("e445a52e51cb9a1d", "hex");

type FieldType = string | { option: FieldType };
export interface IdlEvent {
  name: string;
  fields: Array<{ name: string; type: FieldType }>;
}

export type PerpEventKind = "increase" | "decrease" | "liquidation";

export interface PerpEvent {
  signature: string;
  timestamp: number;
  kind: PerpEventKind;
  event: string;
  owner: string;
  positionKey: string;
  custody: string;
  side: Side | null;
  /** Size change in USD (always positive). For a liquidation: the size wiped out. */
  sizeUsdDelta: number;
  /** Position size after the event, in USD. */
  positionSizeUsd: number;
  priceUsd: number;
}

const KIND: Record<string, PerpEventKind> = {
  IncreasePositionEvent: "increase",
  InstantIncreasePositionEvent: "increase",
  DecreasePositionEvent: "decrease",
  InstantDecreasePositionEvent: "decrease",
  LiquidateFullPositionEvent: "liquidation",
};

export function eventDiscriminator(name: string): Buffer {
  return createHash("sha256").update("event:" + name).digest().subarray(0, 8);
}

/** Borsh decoding of the field types used by these events. */
export function decodeFields(fields: IdlEvent["fields"], buf: Buffer): Record<string, string | number | null> {
  let o = 0;
  const out: Record<string, string | number | null> = {};
  const read = (t: FieldType): string | number | null => {
    if (typeof t === "object") {
      const has = buf[o++];
      return has ? read(t.option) : null;
    }
    switch (t) {
      case "publicKey": {
        const v = b58encode(buf.subarray(o, o + 32));
        o += 32;
        return v;
      }
      case "u8":
      case "bool":
        return buf[o++]!;
      case "u64": {
        const v = buf.readBigUInt64LE(o);
        o += 8;
        return v.toString();
      }
      case "i64": {
        const v = buf.readBigInt64LE(o);
        o += 8;
        return v.toString();
      }
      default:
        throw new Error(`unsupported IDL type ${t}`);
    }
  };
  for (const f of fields) out[f.name] = read(f.type);
  return out;
}

export function eventDecoder(idlEvents: IdlEvent[]) {
  const byDisc = new Map(
    idlEvents.filter((e) => KIND[e.name]).map((e) => [eventDiscriminator(e.name).toString("hex"), e]),
  );
  /** Decodes one inner-instruction payload; null if it is not a position event. */
  return (data: Uint8Array, signature: string, timestamp: number): PerpEvent | null => {
    const d = Buffer.from(data);
    if (d.length < 16 || !d.subarray(0, 8).equals(EVENT_IX_TAG)) return null;
    const ev = byDisc.get(d.subarray(8, 16).toString("hex"));
    if (!ev) return null;
    const f = decodeFields(ev.fields, d.subarray(16));
    const kind = KIND[ev.name]!;
    const positionSizeUsd = Number(f.positionSizeUsd) / USD;
    return {
      signature,
      timestamp,
      kind,
      event: ev.name,
      owner: String(f.owner),
      positionKey: String(f.positionKey),
      custody: String(f.positionCustody),
      side: sideOf(Number(f.positionSide)),
      sizeUsdDelta: kind === "liquidation" ? positionSizeUsd : Number(f.sizeUsdDelta) / USD,
      positionSizeUsd: kind === "liquidation" ? 0 : positionSizeUsd,
      priceUsd: Number(f.price) / USD,
    };
  };
}

/** Minimal shape of a getTransaction (encoding "json") result. */
export interface RpcTx {
  blockTime: number | null;
  transaction: { signatures: string[]; message: { accountKeys: string[] } };
  meta: {
    err: unknown;
    loadedAddresses?: { writable: string[]; readonly: string[] };
    innerInstructions?: Array<{ instructions: Array<{ programIdIndex: number; data: string }> }>;
  } | null;
}

/** All position events of one transaction (failed transactions yield none). */
export function eventsFromTx(tx: RpcTx, decode: ReturnType<typeof eventDecoder>): PerpEvent[] {
  if (!tx.meta || tx.meta.err) return [];
  const keys = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? []),
  ];
  const sig = tx.transaction.signatures[0]!;
  const out: PerpEvent[] = [];
  for (const inner of tx.meta.innerInstructions ?? []) {
    for (const ix of inner.instructions) {
      if (keys[ix.programIdIndex] !== PERPS_PROGRAM) continue;
      const e = decode(b58decode(ix.data), sig, tx.blockTime ?? 0);
      if (e) out.push(e);
    }
  }
  return out;
}

export { b58decode, b58encode };
