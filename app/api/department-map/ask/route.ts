import { aiProviderAvailable } from "@/lib/ai-provider";
import { askProcessMaps, mapQuestionInput } from "@/lib/map-assistant";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

export async function POST(request: Request) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to ask about maps." }, { status: 401 });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403 });
  const input = mapQuestionInput.safeParse(await request.json().catch(() => null));
  if (!input.success) return Response.json({ error: "Choose a scope and ask a question of 2 to 1,000 characters." }, { status: 400 });
  if (!aiProviderAvailable()) return Response.json({ error: "AI is unavailable." }, { status: 503 });
  try {
    const { result } = await askProcessMaps(actor, input.data, AbortSignal.any([request.signal, AbortSignal.timeout(40_000)]));
    return Response.json(result, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "AI could not answer right now. Try again or open a map directly." }, { status: 502 });
  }
}
