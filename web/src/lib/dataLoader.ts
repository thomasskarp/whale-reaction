import eventsRaw from "../repo-data/data/events.json";
import marketsRaw from "../repo-data/data/markets.json";
import cohortRaw from "../repo-data/data/perps-cohort-frozen.json";
import candidatesRaw from "../repo-data/data/candidates.json";
import type {
  CandidatesFile,
  CohortFrozenFile,
  EventMarketBundle,
  EventsFile,
  MarketConfig,
  MarketKey,
  MarketsFile,
  ProofFile,
} from "../types/data";

const proofModules = import.meta.glob<{ default: ProofFile } | ProofFile>(
  "../repo-data/proofs/*.json",
  { eager: true },
);

export const eventsData = eventsRaw as EventsFile;
export const marketsData = marketsRaw as MarketsFile;
export const cohortData = cohortRaw as CohortFrozenFile;
export const candidatesData = candidatesRaw as CandidatesFile;

function unwrapModule(mod: { default: ProofFile } | ProofFile): ProofFile {
  return "default" in mod ? mod.default : mod;
}

export const proofsList: ProofFile[] = Object.values(proofModules)
  .map(unwrapModule)
  .sort((a, b) => new Date(b.event.at).getTime() - new Date(a.event.at).getTime());

export const proofsByEventId: Record<string, ProofFile> = Object.fromEntries(
  proofsList.map((p) => [p.event.id, p]),
);

export interface FlatMarketEntry {
  eventId: string;
  bundle: EventMarketBundle;
  marketKey: MarketKey;
  config: MarketConfig;
}

export function getAllMarketEntries(): FlatMarketEntry[] {
  const result: FlatMarketEntry[] = [];
  const bundles = Object.entries(marketsData).sort(
    ([, a], [, b]) => new Date(a.news.at).getTime() - new Date(b.news.at).getTime(),
  );
  for (const [eventId, bundle] of bundles) {
    for (const key of visibleKeys(bundle)) {
      const config = bundle.markets[key];
      if (config) {
        result.push({ eventId, bundle, marketKey: key, config });
      }
    }
  }
  return result;
}

/**
 * Since Dec 4 the product is ONE market per news (key "W"): whales buy SOL (YES) vs
 * whales sell SOL (NO). Events opened before that only have the old A/B/C markets.
 */
export function visibleKeys(bundle: EventMarketBundle): MarketKey[] {
  if (bundle.markets.W) return ["W"];
  return (["A", "B", "C"] as const).filter((k) => Boolean(bundle.markets[k]));
}

export function isLegacyBundle(bundle: EventMarketBundle): boolean {
  return !bundle.markets.W;
}

/** Labels for the two sides of a market (YES/NO on-chain). */
export function sideLabels(key: MarketKey): { yes: string; no: string; yesShort: string; noShort: string } {
  if (key === "W") {
    return { yes: "A · Whales buy SOL", no: "B · Whales sell SOL", yesShort: "BUY", noShort: "SELL" };
  }
  return { yes: "YES", no: "NO", yesShort: "YES", noShort: "NO" };
}

export const MARKET_QUESTION_COPY: Record<
  MarketKey,
  { badge: string; title: string; rule: string }
> = {
  W: {
    badge: "Whale move",
    title: "Do the whales buy or sell SOL?",
    rule: "A wins if more of the 153 whales add SOL long exposure (open/increase a long or close a short) than reduce it in the 24h after the news; B wins otherwise. Tie: the net USD change decides. No whale moves: B. Read straight from Jupiter Perps on-chain events — no oracle.",
  },
  A: {
    badge: "A · Positioning",
    title: "More whales go long SOL?",
    rule: "Counts distinct whales (1 whale = 1 vote, not USD volume) over the 24h post-news window.",
  },
  B: {
    badge: "B · Liquidations",
    title: "More whale liquidations than prior 24h?",
    rule: "Compares total USD liquidated across the 153-whale SOL perps cohort vs. the preceding 24h baseline.",
  },
  C: {
    badge: "C · Price",
    title: "SOL higher 24h after release?",
    rule: "Pyth SOL/USD read on-chain on Solana at news release vs. 24h window end.",
  },
};
