import { currentActor } from "@/lib/web-auth";
import { readSourceStructure, sourceForAgent } from "@/lib/agents";
import { WorkflowError } from "@/lib/workflow";

export async function GET(_request: Request,
  { params }: RouteContext<"/api/agents/[id]/sources/[sourceId]/text">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to read this source." }, { status: 401 });
  const { id, sourceId } = await params;
  try {
    const source = sourceForAgent(actor, id, sourceId);
    return Response.json({ filename: source.filename, text: source.extracted_text, structure: readSourceStructure(source) },
      { headers: { "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
