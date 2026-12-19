import { assistantEnabled } from "@/lib/assistant-settings";
import { z } from "zod";
import { assessChatExample } from "@/lib/ai-chat-example";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

const headers = { "Cache-Control": "no-store" };
const exampleRequest = z.object({}).strict();

export async function POST(request: Request) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to assess the example." }, { status: 401, headers });
  if (!assistantEnabled()) return Response.json({ error: "The AI assistant is turned off for this workspace." },
    { status: 403, headers: { "Cache-Control": "no-store" } });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403, headers });
  if (!exampleRequest.safeParse(await request.json().catch(() => null)).success)
    return Response.json({ error: "This assessment uses a built-in example." }, { status: 400, headers });

  try {
    return Response.json(await assessChatExample(actor, request.signal), { headers });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status, headers });
    return Response.json({ error: "Could not assess the fictional example." }, { status: 502, headers });
  }
}
