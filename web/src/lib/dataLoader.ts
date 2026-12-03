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
    for (const key of ["A", "B", "C"] as const) {
      const config = bundle.markets[key];
      if (config) {
        result.push({ eventId, bundle, marketKey: key, config });
      }
    }
  }
  return result;
}

export const MARKET_QUESTION_COPY: Record<
  MarketKey,
  { badge: string; title: string; rule: string }
> = {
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
