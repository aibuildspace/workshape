import { currentActor } from "@/lib/web-auth";
import { extractDocument, MAX_UPLOAD_BYTES } from "@/lib/document-input";
import { addDocumentVersion } from "@/lib/team-tools";
import { WorkflowError } from "@/lib/workflow";

export async function POST(request: Request, { params }: RouteContext<"/api/team-documents/[domainId]/upload">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to upload." }, { status: 401 });
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File) || file.size > MAX_UPLOAD_BYTES)
    return Response.json({ error: "Choose a file under 5 MB." }, { status: 400 });
  const { domainId } = await params;
  try {
    const bytes = Buffer.from(await file.arrayBuffer());
    const document = await extractDocument(file.name, bytes);
    const documentId = String(form?.get("documentId") || "") || null;
    const versionText = String(form?.get("expectedVersion") || "");
    const expectedVersion = versionText ? Number(versionText) : null;
    const saved = addDocumentVersion(actor, domainId, { documentId, expectedVersion,
      title: String(form?.get("title") || ""), filename: document.filename,
      mediaType: document.mediaType, text: document.text, bytes,
      referenceCode: String(form?.get("referenceCode") || ""),
      category: String(form?.get("category") || ""),
      ownerId: String(form?.get("ownerId") || "") || null,
      reviewDueDate: String(form?.get("reviewDueDate") || "") || null,
      description: String(form?.get("description") || "") });
    return Response.json(saved);
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    throw error;
  }
}
