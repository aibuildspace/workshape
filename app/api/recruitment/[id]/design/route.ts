import { suggestRecruitmentDesign } from "@/lib/recruitment-ai";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

const headers = { "Cache-Control": "no-store" };
export async function POST(request: Request, { params }: RouteContext<"/api/recruitment/[id]/design">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to customise recruitment pages." }, { status: 401, headers });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403, headers });
  try {
    const body = await request.text();
    if (body.length > 6000) throw new WorkflowError("Keep the design brief and page settings under 6,000 characters.", 413);
    const input = JSON.parse(body);
    return Response.json(await suggestRecruitmentDesign(actor, (await params).id, input,
      AbortSignal.any([request.signal, AbortSignal.timeout(25_000)])), { headers });
  } catch (error) {
    return Response.json({ error: error instanceof WorkflowError ? error.message :
      "The AI design is unavailable. Your page settings are still editable." }, { status: error instanceof WorkflowError ? error.status : 502, headers });
  }
}
