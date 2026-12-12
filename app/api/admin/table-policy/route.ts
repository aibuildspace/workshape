import { reviewTablePermission } from "@/lib/dbt-config";
import { inspectTableAccess } from "@/lib/dbt-tables";
import { currentWebSession } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

export async function POST(request: Request) {
  const session = await currentWebSession();
  if (!session || session.impersonating || session.signedIn.role !== "function_owner")
    return Response.json({ error: "Table permissions are unavailable." }, { status: 404 });
  if (!allowsWebMutation(request)) return Response.json({ error: "Open Workshape directly before changing a policy." }, { status: 403 });
  try {
    const input = await request.json().catch(() => null);
    const result = input?.action === "inspect"
      ? await inspectTableAccess(session.signedIn, input)
      : reviewTablePermission(session.signedIn, input);
    return Response.json(result,
      { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
