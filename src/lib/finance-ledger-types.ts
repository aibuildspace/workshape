export const ledgerComparisons = {
  budget: "Approved budget",
  forecast: "Approved forecast",
  previous: "Previous month",
} as const;

export const ledgerComparisonKeys = ["budget", "forecast", "previous"] as const;
export type LedgerComparison = typeof ledgerComparisonKeys[number];
export type LedgerScope = { period: string; account?: string; costCenter?: string };
export type LedgerAnalysisScope = LedgerScope & { comparison: LedgerComparison };
export type LedgerPostingScope = LedgerScope & { start?: string; journal?: string };

export type LedgerEvidence = {
  reference: string;
  account: string;
  costCenter: string;
  actual: number;
  comparison: number | null;
  variance: number | null;
};

export type LedgerVarianceSource = {
  comparison: LedgerComparison;
  basisPeriod: string;
  planVersionId: string | null;
  actual: number;
  baseline: number;
  variance: number;
};

export type LedgerAnalysisEvidence = LedgerEvidence & {
  varianceDraft: { fingerprint: string; note: string | null } | null;
};

export type LedgerAnalysis = {
  status: "answered" | "needs_detail" | "insufficient_evidence";
  answer: string;
  evidence: LedgerAnalysisEvidence[];
  scope: LedgerAnalysisScope;
  basisPeriod: string | null;
  scopeCount: number;
  evaluatedCount: number;
  includedUnrecordedComparisons: boolean;
  traceId: string | null;
};

export type LedgerPosting = {
  period: string;
  id: number;
  journal: string;
  account: string;
  costCenter: string;
  description: string;
  debit: number;
  credit: number;
};

export type LedgerPostings = { rows: LedgerPosting[]; next: number | null };

export function formatLedgerAmount(cents: number | null) {
  if (cents === null) return "—";
  const absolute = Math.abs(cents);
  return `${cents < 0 ? "-" : ""}${Math.floor(absolute / 100).toLocaleString("en-AU")}.${String(absolute % 100).padStart(2, "0")}`;
}
