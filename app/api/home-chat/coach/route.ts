import { assistantEnabled } from "@/lib/assistant-settings";
import { z } from "zod";
import { aiModel, aiProviderAvailable } from "@/lib/ai-provider";
import { aiModelRoute, runRoutedAi } from "@/lib/ai-model-routing";
import { coachAppPrompt } from "@/lib/ai-prompt-coaching";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";

const coachInput = z.object({ draft: z.string().trim().min(1).max(1000), rewrite: z.boolean() }).strict();
const noStore = { "Cache-Control": "no-store" };

export async function POST(request: Request) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to check your prompt." }, { status: 401, headers: noStore });
  if (!assistantEnabled()) return Response.json({ error: "The AI assistant is turned off for this workspace." },
    { status: 403, headers: { "Cache-Control": "no-store" } });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403, headers: noStore });
  if (actor.role !== "function_owner")
    return Response.json({ error: "App prompt coaching is available to the HR function owner." }, { status: 403, headers: noStore });
  const body = coachInput.safeParse(await request.json().catch(() => null));
  if (!body.success)
    return Response.json({ error: "Enter a draft message of up to 1,000 characters." }, { status: 400, headers: noStore });
  if (!aiProviderAvailable())
    return Response.json({ error: "Connect an AI provider to check your prompt." }, { status: 503, headers: noStore });
  try {
    const { draft, rewrite } = body.data;
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(12_000)]);
    const result = await runRoutedAi(aiModelRoute(rewrite ? "reasoning" : "fast"), signal,
      (model) => coachAppPrompt(aiModel(model), draft, rewrite, signal));
    return Response.json(result.output, { headers: noStore });
  } catch {
    return Response.json({ error: "Could not check this prompt. You can keep editing or send it." }, { status: 502, headers: noStore });
  }
}
