import { currentActor } from "@/lib/web-auth";
import { documentFile } from "@/lib/team-tools";
import { WorkflowError } from "@/lib/workflow";

export async function GET(_request: Request,
  { params }: RouteContext<"/api/team-documents/[domainId]/[documentId]/[version]">) {
  const actor = await currentActor();
  if (!actor) return new Response(null, { status: 401 });
  const { domainId, documentId, version } = await params;
  try {
    const file = documentFile(actor, domainId, documentId, Number(version));
    return new Response(new Uint8Array(file.bytes), { headers: {
      "Content-Type": file.mediaType, "Content-Length": String(file.bytes.length),
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file.filename)}`,
      "Cache-Control": "private, no-store",
    } });
  } catch (error) {
    if (error instanceof WorkflowError) return new Response(null, { status: error.status });
    throw error;
  }
}
