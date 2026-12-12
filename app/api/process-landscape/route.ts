import { z } from "zod";
import { removeProcessLandscapeLink, saveProcessLandscapeLink } from "@/lib/process-landscape";
import { currentActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

const requestSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("save"), sourceMapId: z.uuid(), targetMapId: z.uuid(),
    label: z.string().trim().min(2).max(100) }).strict(),
  z.object({ action: z.literal("remove"), id: z.uuid() }).strict(),
]);

export async function POST(request: Request) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to manage handoffs." }, { status: 401 });
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const body = requestSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "Review the handoff and try again." }, { status: 400 });
  try {
    return Response.json(body.data.action === "save"
      ? saveProcessLandscapeLink(actor, { sourceMapId: body.data.sourceMapId,
        targetMapId: body.data.targetMapId, label: body.data.label })
      : removeProcessLandscapeLink(actor, body.data.id));
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
