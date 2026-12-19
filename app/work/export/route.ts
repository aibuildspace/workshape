import { currentActor } from "@/lib/web-auth";
import { caseCsv } from "@/lib/case-table";
import { caseRowsForWork, workFilters } from "@/lib/work-queue";
import { listCases } from "@/lib/workflow";

export async function GET(request: Request) {
  const actor = await currentActor();
  if (!actor) return new Response("Sign in to export cases.", { status: 401 });
  const cases = listCases(actor, true);
  const canReview = actor.role !== "employee" || cases.some((item) => !item.needsAction && !item.isRequester);
  const url = new URL(request.url);
  const filters = workFilters(Object.fromEntries(url.searchParams), canReview);
  const rows = caseRowsForWork(actor, cases, filters);
  return new Response(caseCsv(rows), { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": `attachment; filename="daywide-${filters.view}-cases.csv"`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  } });
}
