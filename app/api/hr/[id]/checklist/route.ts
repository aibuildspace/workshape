import { suggestLifecycleChecklist } from "@/lib/hr-lifecycle-ai";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

const responseHeaders = { "Cache-Control": "no-store" };

export async function POST(request: Request, { params }: RouteContext<"/api/hr/[id]/checklist">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to suggest a checklist." }, { status: 401, headers: responseHeaders });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403, headers: responseHeaders });
  const { id } = await params;
  try {
    if (Number(request.headers.get("content-length")) > 2048) throw new WorkflowError("Choose a transition type and work arrangement.", 413);
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(25_000)]);
    const input = await request.json().catch(() => null);
    return Response.json(await suggestLifecycleChecklist(actor, id, input, signal), { headers: responseHeaders });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status, headers: responseHeaders });
    return Response.json({ error: "AI could not suggest a checklist. You can continue with the starter tasks." },
      { status: 502, headers: responseHeaders });
  }
}
