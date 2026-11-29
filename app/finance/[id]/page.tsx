import Link from "next/link";
import { departmentBackHref, departmentBackLabel, departmentContext } from "@/lib/department-navigation";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { FinanceWorkspace } from "@/components/finance-workspace";
import { financeDetail } from "@/lib/finance";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export default async function FinancePage({ params, searchParams }: PageProps<"/finance/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const query = await searchParams;
  let detail;
  try { detail = financeDetail(actor, id, typeof query.period === "string" ? query.period : undefined,
    typeof query.version === "string" ? query.version : undefined); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const view = typeof query.view === "string" && ["actuals", "budgets", "forecasts", "spend", "close"].includes(query.view)
    ? query.view as "actuals" | "budgets" | "forecasts" | "spend" | "close" : "actuals";
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading"><div><Link className="back-link text-link" href={departmentBackHref(id, "library", query)}>← {departmentBackLabel(query, `${detail.domain.name} library`)}</Link>
      <h1>Finance</h1><p>Ledger actuals, plans, spend, and month-end decisions in one department.</p></div></header>
    <FinanceWorkspace detail={JSON.parse(JSON.stringify(detail)) as typeof detail} view={view}
      departmentContext={departmentContext(query)} />
  </Shell>;
}
