import { recruitmentCandidateCv } from "@/lib/recruitment";
import { currentActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";
export async function GET(_request: Request, { params }: RouteContext<"/api/recruitment/[id]/candidates/[candidateId]/cv">) {
  const actor = await currentActor();
  if (!actor) return new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
  try {
    const { id, candidateId } = await params; const cv = recruitmentCandidateCv(actor, id, candidateId);
    const filename = encodeURIComponent(cv.filename).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`);
    return new Response(new Uint8Array(cv.content), { headers: { "Content-Type": cv.mediaType, "Content-Disposition": `attachment; filename*=UTF-8''${filename}`,
      "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
  } catch (error) { return new Response(null, { status: error instanceof WorkflowError ? error.status : 404, headers: { "Cache-Control": "no-store" } }); }
}
