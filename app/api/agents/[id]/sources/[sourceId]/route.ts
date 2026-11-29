import { currentActor } from "@/lib/web-auth";
import { sourceForAgent } from "@/lib/agents";
import { db } from "@/lib/db";
import { WorkflowError } from "@/lib/workflow";

export async function GET(_request: Request, { params }: RouteContext<"/api/agents/[id]/sources/[sourceId]">) {
  const actor = await currentActor();
  if (!actor) return new Response(null, { status: 401 });
  const { id, sourceId } = await params;
  try {
    const source = sourceForAgent(actor, id, sourceId);
    const row = db().prepare("SELECT bytes FROM agent_sources WHERE id = ?").get(sourceId) as { bytes: Uint8Array };
    return new Response(Buffer.from(row.bytes), { headers: {
      "Content-Type": source.media_type, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(source.filename)}`,
      "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
    } });
  } catch (error) {
    if (error instanceof WorkflowError) return new Response(null, { status: error.status });
    throw error;
  }
}
