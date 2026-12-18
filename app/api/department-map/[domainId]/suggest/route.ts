import { z } from "zod";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { readChatFileUpload } from "@/lib/ai-chat-files";
import { suggestionInput, suggestProcessMap } from "@/lib/map-assistant";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

export async function POST(request: Request, { params }: RouteContext<"/api/department-map/[domainId]/suggest">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to use AI suggestions." }, { status: 401 });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403 });
  const { domainId } = await params;
  const contentType = request.headers.get("content-type") ?? "";
  const multipart = /^multipart\/form-data\b/i.test(contentType);
  const expectedActor = request.headers.get("x-workshape-chat-actor");
  if ((multipart || expectedActor !== null) && expectedActor !== actor.id)
    return Response.json({ error: "Your account changed. Reload before drafting a process." }, { status: 409 });
  try {
    // Allow space for the validated proposal and recent turns in addition to the file limit.
    const upload = multipart ? await readChatFileUpload(request, contentType, 512 * 1024) : undefined;
    const body = suggestionInput.safeParse(upload ? upload.input : await request.json().catch(() => null));
    if (!body.success || !z.uuid().safeParse(domainId).success)
      throw new WorkflowError("Check your message and process map. Use up to 6,000 characters per message.");
    if (body.data.conversation && expectedActor !== actor.id)
      throw new WorkflowError("Your account changed. Reload before continuing this chat.", 409);
    if (!aiProviderAvailable()) throw new WorkflowError("AI is unavailable. You can develop the map manually.", 503);
    const { result, traceId } = await suggestProcessMap(actor, domainId, body.data, upload?.files ?? [],
      AbortSignal.any([request.signal, AbortSignal.timeout(60_000)]));
    return Response.json({ ...result, questions: result.map?.questions ?? [], traceId });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "AI could not suggest a map right now. Continue manually or try again." }, { status: 502 });
  }
}
