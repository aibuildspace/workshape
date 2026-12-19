export const reportNames = {
  dashboard: "Executive dashboard", trial: "Trial balance", ledger: "General ledger balances", profit: "Profit and loss", costs: "Cost breakdown",
  balance: "Balance sheet", cash: "Cash flow",
};
export const classes = {
  cash: "Cash and cash equivalents", asset: "Other assets", liability: "Liabilities", equity: "Equity",
  income: "Income", expense: "Expenses",
};
export const activities = {
  operating: "Operating", investing: "Investing", financing: "Financing", exchange: "Exchange rate effects",
};
export type AccountRule = {
  account: string; label: string; category: keyof typeof classes; group: string; subgroup: string;
  activity: keyof typeof activities | "";
};
export type CenterRule = { center: string; label: string; division: string; team: string };
export type ReportRow = {
  label: string; values: (number | null)[]; kind: "line" | "group" | "total" | "result";
  depth: number; account?: string; center?: string; dimensionLabel?: string;
};

// The download font covers Latin, Greek and Cyrillic. Browser printing uses system fonts for other scripts.
export function useBrowserPdf(scope: string, rows: ReportRow[]) {
  const unsupported = /[^\x20-\x7e\u00a0-\u024f\u0370-\u052f\u2000-\u206f\u20ac]/;
  return unsupported.test(scope) || rows.some(r => unsupported.test(r.label));
}
