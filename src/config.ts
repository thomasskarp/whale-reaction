import { readFileSync } from "node:fs";
import type { BotFilterConfig } from "./filter/signals.ts";
import type { CohortConfig } from "./cohort/selectCohort.ts";

export interface RulesConfig {
  version: number;
  cohort: CohortConfig & { pnlLookbackDays: number; refresh: string };
  botFilter: BotFilterConfig;
  counting: { assets: string[]; minTradeUsd: number; windowHours: number };
  markets: { B: { exchangeInflowThresholdUsd: number }; C: { priceAverageMinutes: number } };
  perps: {
    program: string;
    minOpenUsd: number;
    size: number;
    markets: Array<"SOL" | "BTC" | "ETH">;
    windowHours: number;
    minNetChangeUsd: number;
    marketB: string;
    botFilter: { maxPositionTxPerDay: number; neverSleeps: { minIdleHours: number; maxAwakeDaysShare: number } };
  };
}

export const ROOT = new URL("../", import.meta.url);

export function readJson<T>(relative: string): T {
  return JSON.parse(readFileSync(new URL(relative, ROOT), "utf8")) as T;
}

export function loadRules(): { rules: RulesConfig; raw: string } {
  const raw = readFileSync(new URL("config/cohort.json", ROOT), "utf8");
  return { rules: JSON.parse(raw) as RulesConfig, raw };
}
