import { libraryToolManifest } from "./tool-manifests";

export const ledgerHeaders = ["journal", "period", "account", "cost_center", "description", "debit", "credit"];
export const planHeaders = ["period", "account", "cost_center", "amount"];
export type FinanceUploadKind = "ledger" | "budget" | "forecast";

export function financeUploadDefinition(kind: FinanceUploadKind) {
  const toolId = { ledger: "finance-actuals", budget: "finance-planner", forecast: "finance-forecast" } as const;
  return libraryToolManifest(toolId[kind]).imports[kind];
}

export function financeExampleCsv(kind: FinanceUploadKind, period: string) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) throw new Error("Choose a valid reporting period.");
  const rows = kind === "ledger" ? [ledgerHeaders,
    ["EXAMPLE-001", period, "TRAVEL", "OPS", "Example expense", "100.00", "0.00"],
    ["EXAMPLE-001", period, "CASH", "OPS", "Example payment", "0.00", "100.00"],
  ] : [planHeaders, [period, "TRAVEL", "OPS", "100.00"], [period, "CASH", "OPS", "-100.00"]];
  return rows.map((row) => row.join(",")).join("\n") + "\n";
}
