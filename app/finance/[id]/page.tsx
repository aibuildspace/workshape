import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { FinancialReports } from "@/components/financial-reports";
import { financialReport, reportQuery } from "@/lib/finance-reports";
import { FinanceWorkspace } from "@/components/finance-workspace";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { financeDetail, financeLedgerScopeSchema, financeLedgerPostings, financeLedgerPostingsSchema } from "@/lib/finance";
import { canUsePayrollPayments } from "@/lib/payroll";
import { toolBack, toolContext } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { workReturn } from "@/lib/work-queue";
import { WorkflowError } from "@/lib/workflow";

export default async function FinancePage({ params, searchParams }: PageProps<"/finance/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const query = await searchParams;
  let detail;
  try { detail = financeDetail(actor, id, typeof query.period === "string" ? query.period : undefined,
    typeof query.version === "string" ? query.version : undefined,
    query.view === "close" && typeof query.variance === "string" ? query.variance : undefined); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const view = typeof query.view === "string" && ["actuals", "budgets", "forecasts", "spend", "close", "reports"].includes(query.view)
    ? query.view as "actuals" | "budgets" | "forecasts" | "spend" | "close" | "reports" : "actuals";
  const draft = view === "close" && query.period === detail.period
    ? financeLedgerScopeSchema.safeParse({ period: query.period, account: query.account, costCenter: query.costCenter })
    : null;
  const initialReview = draft?.success && draft.data.account && draft.data.costCenter &&
    detail.comparison.some(row => row.account === draft.data.account && row.costCenter === draft.data.costCenter)
    ? { account: draft.data.account, costCenter: draft.data.costCenter,
      journal: typeof query.journal === "string" && query.journal.length <= 80 ? query.journal : "" } : undefined;
  const postingScope = view === "actuals" && query.postings === "1"
    ? financeLedgerPostingsSchema.safeParse({ start: query.start, period: detail.period, account: query.account, costCenter: query.costCenter, journal: query.journal })
    : null;
  const work = workReturn(query);
  const context = Object.fromEntries(Object.entries({...toolContext(query),...work?.origin})
    .filter((pair):pair is [string,string] => typeof pair[1]==="string" && !!pair[1]));
  let reportHref: string | undefined;
  if (postingScope?.success && detail.reportsInstalled && typeof query.fromReport === "string") {
    const filters = new URLSearchParams(query.fromReport);
    const origin = reportQuery.safeParse(Object.fromEntries(filters));
    if (origin.success && filters.size===new Set(filters.keys()).size) {
      for (const [key,value] of Object.entries(context)) filters.set(key,value);
      reportHref = `/finance/${id}?view=reports&${filters}#report-sheet`;
    }
  }
  const initialPostings = postingScope?.success
    ? { scope: postingScope.data, reportHref, result: financeLedgerPostings(actor, id, postingScope.data) }
    : undefined;
  const source = toolBack(query, detail.domain);
  const back = work ?? source;
  let reportPanel;
  if (view === "reports") {
    if (!detail.reportsInstalled) notFound();
    try {
      const data = financialReport(actor,id,{report:query.report ?? "trial",start:query.start ?? detail.period,
        period:query.period ?? detail.period,chart:query.chart || undefined,center:query.center,breakdown:query.breakdown});
      reportPanel = <FinancialReports key={id+data.report} id={id} data={data} context={context} aiAvailable={aiProviderAvailable()} />;
    } catch (error) {
      if (!(error instanceof WorkflowError)) throw error;
      if (error.status===404) notFound();
      reportPanel = <p className="notice">{error.message} <Link href={`/finance/${id}?view=reports`} className="text-link">Reset filters</Link></p>;
    }
  }
  return <Shell actor={actor} section={work ? "work" : source.section}>
    <header className="workspace-heading"><div><Link className="back-link text-link" href={back.href}>← {back.label}</Link>
      <h1>Finance</h1>{detail.domain.name !== "Finance" && <p>{detail.domain.name}</p>}</div></header>
    <FinanceWorkspace reportPanel={reportPanel} detail={JSON.parse(JSON.stringify(detail)) as typeof detail} view={view}
      aiAvailable={aiProviderAvailable()} canConfigureAi={actor.role === "function_owner"}
      navigation={toolContext(query)} initialPostings={initialPostings} initialReview={initialReview} workOrigin={work?.origin}
      canOpenPayroll={canUsePayrollPayments(actor, id)} />
  </Shell>;
}
