import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { FinanceWorkspace } from "@/components/finance-workspace";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { financeDetail, financeLedgerPostings, financeLedgerScopeSchema } from "@/lib/finance";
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
  const view = typeof query.view === "string" && ["actuals", "budgets", "forecasts", "spend", "close"].includes(query.view)
    ? query.view as "actuals" | "budgets" | "forecasts" | "spend" | "close" : "actuals";
  const postingScope = view === "actuals" && query.postings === "1"
    ? financeLedgerScopeSchema.safeParse({ period: detail.period, account: query.account, costCenter: query.costCenter })
    : null;
  const initialPostings = postingScope?.success
    ? { scope: postingScope.data, result: financeLedgerPostings(actor, id, postingScope.data) }
    : undefined;
  const work = workReturn(query);
  const source = toolBack(query, detail.domain);
  const back = work ?? source;
  return <Shell actor={actor} section={work ? "work" : source.section}>
    <header className="workspace-heading"><div><Link className="back-link text-link" href={back.href}>← {back.label}</Link>
      <h1>Finance</h1>{detail.domain.name !== "Finance" && <p>{detail.domain.name}</p>}</div></header>
    <FinanceWorkspace detail={JSON.parse(JSON.stringify(detail)) as typeof detail} view={view}
      aiAvailable={aiProviderAvailable()} canConfigureAi={actor.role === "function_owner"}
      navigation={toolContext(query)} initialPostings={initialPostings} workOrigin={work?.origin}
      canOpenPayroll={canUsePayrollPayments(actor, id)} />
  </Shell>;
}
