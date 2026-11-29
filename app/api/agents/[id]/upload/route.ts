import { currentActor } from "@/lib/web-auth";
import { convertSourceFile, MAX_UPLOAD_BYTES } from "@/lib/document-input";
import { requireActiveAgent, saveSource } from "@/lib/agents";
import { WorkflowError } from "@/lib/workflow";

export async function POST(request: Request, { params }: RouteContext<"/api/agents/[id]/upload">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to upload." }, { status: 401 });
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const length = Number(request.headers.get("content-length") || 0);
  if (length > MAX_UPLOAD_BYTES + 100_000) return Response.json({ error: "Choose a file under 5 MB." }, { status: 413 });
  const { id } = await params;
  try {
    requireActiveAgent(actor, id);
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new WorkflowError("Choose a file to upload.");
    if (file.size > MAX_UPLOAD_BYTES) throw new WorkflowError("Choose a file under 5 MB.");
    const bytes = Buffer.from(await file.arrayBuffer());
    const extracted = await convertSourceFile(file.name, bytes);
    return Response.json(saveSource(actor, id, { ...extracted, bytes }));
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status });
    return Response.json({ error: "The file could not be uploaded." }, { status: 500 });
  }
}
