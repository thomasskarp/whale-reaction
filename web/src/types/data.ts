export type MarketKey = "A" | "B" | "C" | "W";

export interface MacroEvent {
  id: string;
  title: string;
  at: string;
  source: string;
  verified: boolean;
}

export interface EventsFile {
  note?: string;
  events: MacroEvent[];
}

export interface MarketConfig {
  key: MarketKey;
  name: string;
  endTs: number;
  outcome: string;
  marketId: number;
  market: string;
  createSignature: string;
  liquidityMusdc: number;
}

export interface EventMarketBundle {
  cluster: string;
  news: MacroEvent;
  authority: string;
  openedAt: string;
  markets: Partial<Record<MarketKey, MarketConfig>>;
}

export type MarketsFile = Record<string, EventMarketBundle>;

export interface CohortMember {
  wallet: string;
  openUsd: number;
  positionTx30d: number;
  positions?: Array<{
    address: string;
    custody: string;
    side: string;
  }>;
}

export interface RejectedCandidate {
  wallet: string;
  openUsd: number;
  reason: string;
}

export interface CohortFrozenFile {
  version: number;
  kind: string;
  frozenAt: string;
  rule: string;
  hash: string;
  wallets: string[];
  openInterest: Record<string, { long: number; short: number; positions: number }>;
  members: CohortMember[];
  rejected: RejectedCandidate[];
}

export interface CandidateEntry {
  wallet: string;
  pnl90dUsd: number | null;
  balanceUsd: number;
  solUsd: number;
  stakedSolUsd: number;
  tokenUsd: number;
  labels: string[];
  solscanTag?: string;
  source: string;
}

export interface CandidatesFile {
  note: string;
  source: string;
  readAt: string;
  candidates: CandidateEntry[];
}

export interface WindowTotals {
  whalesUp: number;
  whalesDown: number;
  whalesFlat: number;
  netLongChangeUsd: number;
  liquidatedUsd: number;
  eventsCounted: number;
}

export interface WhaleMoveSummary {
  wallet: string;
  netLongChangeUsd: number;
  events: number;
  direction: "up" | "down" | "flat" | string;
}

export interface ProofItem {
  signature: string;
  timestamp: number;
  kind: string;
  event: string;
  owner: string;
  positionKey: string;
  custody: string;
  side: string;
  sizeUsdDelta: number;
  positionSizeUsd: number;
  priceUsd: number;
  explorer: string;
}

export interface ProofFile {
  event: MacroEvent;
  window: { from: string; to: string };
  cohortHash: string;
  cohortSize: number;
  rulesHash: string;
  markets: string[];
  totals: WindowTotals;
  baseline: WindowTotals;
  price: {
    atNews: number;
    windowEndAverage: number;
    source: string;
  };
  outcomes: Record<string, "YES" | "NO" | string>;
  moves: WhaleMoveSummary[];
  items: ProofItem[];
  generatedAt: string;
}
