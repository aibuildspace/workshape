import { runWorkspaceSkill, skillRequest } from "@/lib/skill-run";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

export async function POST(request: Request) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to use skills." }, { status: 401 });
  if (!allowsWebMutation(request)) return Response.json({ error: "Open Daywide directly to run a skill." }, { status: 403 });
  if (Number(request.headers.get("content-length")) > 400_000)
    return Response.json({ error: "Shorten the source material and try again." }, { status: 413 });
  const input = skillRequest.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Check the selected skill and source material." }, { status: 400 });
  try {
    const result = await runWorkspaceSkill(actor, input.data, AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]));
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "AI could not prepare a draft. Try again or continue manually." }, { status: 502 });
  }
}
