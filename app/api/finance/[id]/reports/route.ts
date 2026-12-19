import { z } from "zod";
import { currentActor } from "@/lib/web-auth";
import { reportQuery } from "@/lib/finance-reports";
import { exportFinancialReport } from "@/lib/finance-report-export";
import { WorkflowError } from "@/lib/workflow";

const headers = { "Cache-Control":"private, no-store", "X-Content-Type-Options":"nosniff" };
export async function GET(request: Request, { params }: RouteContext<"/api/finance/[id]/reports">) {
  const actor = await currentActor();
  if (!actor) return Response.json({error:"Sign in again."},{status:401,headers});
  const {id} = await params;
  const search = new URL(request.url).searchParams;
  const {format,...raw} = Object.fromEntries(search);
  const query = reportQuery.safeParse(raw);
  if (!z.uuid().safeParse(id).success || !query.success || !["pdf","xlsx"].includes(format) ||
    new Set(search.keys()).size !== search.size) return Response.json({error:"Check the report filters."},{status:400,headers});
  try {
    const file = await exportFinancialReport(actor,id,query.data,format);
    return new Response(file.bytes,{headers:{...headers,"Content-Type":file.type,
      "Content-Disposition":`attachment; filename="${file.filename}"`}});
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({error:error.message},{status:error.status,headers});
    return Response.json({error:"The report could not be exported."},{status:500,headers});
  }
}
