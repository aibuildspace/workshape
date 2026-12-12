import { currentWebSession } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { checkTablePolicies, draftTableEditGrant, parseDbtConfig, runTablePolicyChecks, saveTableConfig, tableConfig, tablePolicyPreview } from "@/lib/dbt-config";
import { WorkflowError } from "@/lib/workflow";
import { runLocalDbtBuild } from "@/lib/dbt-run";

export async function GET() {
  const session = await currentWebSession();
  if (!session || session.impersonating || session.signedIn.role !== "function_owner")
    return Response.json({ error: "Table configuration is unavailable." }, { status: 404 });
  return Response.json(tableConfig(session.signedIn), { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const session = await currentWebSession();
  if (!session || session.impersonating || session.signedIn.role !== "function_owner")
    return Response.json({ error: "Table configuration is unavailable." }, { status: 404 });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403 });
  const body = await request.json().catch(() => null);
  try {
    if (body?.action === "draftEdit") {
      const yaml = draftTableEditGrant(body.yaml, { model: body.model, role: body.role,
        column: body.column, allowed: body.allowed });
      const config = parseDbtConfig(yaml);
      return Response.json({ yaml, policyPreview: tablePolicyPreview(config), checks: checkTablePolicies(config) },
        { headers: { "Cache-Control": "no-store" } });
    }
    if (body?.action === "preview") {
      const config = parseDbtConfig(body.yaml);
      return Response.json({ policyPreview: tablePolicyPreview(config), checks: checkTablePolicies(config) },
        { headers: { "Cache-Control": "no-store" } });
    }
    if (body?.action === "save") return Response.json(saveTableConfig(session.signedIn, body.yaml, body.revision, body.fileHash));
    if (body?.action === "run") return Response.json(runTablePolicyChecks(session.signedIn));
    if (body?.action === "build") return Response.json(await runLocalDbtBuild(session.signedIn));
    return Response.json({ error: "Choose a valid action." }, { status: 400 });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
