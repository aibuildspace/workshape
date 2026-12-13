import { revalidatePath } from "next/cache";
import { financeFileLimit } from "@/lib/finance-file";
import { requireFinanceUpload, uploadFinanceFile } from "@/lib/finance";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";

const requestLimit = financeFileLimit + 16_384;

async function readUpload(request: Request) {
  const tooLarge = () => new WorkflowError("Choose a Finance file up to 2 MB.", 413);
  if (Number(request.headers.get("content-length")) > requestLimit) throw tooLarge();
  const contentType = request.headers.get("content-type") ?? "";
  if (!request.body || !/^multipart\/form-data\b/i.test(contentType))
    throw new WorkflowError("Choose a file to upload.");
  let size = 0;
  const bounded = request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, output) {
      size += chunk.byteLength;
      if (size > requestLimit) throw tooLarge();
      output.enqueue(chunk);
    },
  }));
  try {
    return await new Response(bounded, { headers: { "content-type": contentType } }).formData();
  } catch (error) {
    if (error instanceof WorkflowError) throw error;
    throw new WorkflowError("The upload could not be read. Choose the file again.");
  }
}

export async function POST(request: Request, { params }: RouteContext<"/api/finance/[id]/upload/[kind]">) {
  const actor = await currentActor();
  const headers = { "Cache-Control": "no-store" };
  if (!actor) return Response.json({ error: "Sign in again to upload." }, { status: 401, headers });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403, headers });
  const { id, kind } = await params;
  if (kind !== "ledger" && kind !== "budget" && kind !== "forecast") return new Response(null, { status: 404, headers });
  try {
    requireFinanceUpload(actor, id, kind);
    const form = await readUpload(request);
    const file = form.get("file");
    const label = form.get("label");
    if (!(file instanceof File) || form.getAll("file").length !== 1)
      throw new WorkflowError("Choose one Finance file to upload.");
    if (file.size > financeFileLimit) throw new WorkflowError("Choose a Finance file up to 2 MB.", 413);
    if (kind !== "ledger" && typeof label !== "string") throw new WorkflowError("Enter a version name.");
    const { count } = await uploadFinanceFile(actor, id, kind, file, typeof label === "string" ? label : "");
    revalidatePath(`/finance/${id}`);
    const lines = `${count} ${count === 1 ? "line" : "lines"}`;
    const success = kind === "ledger" ? `Imported ${lines} into the ledger.` : `Created a ${kind} draft with ${lines}.`;
    return Response.json({ success }, { status: 201, headers });
  } catch (error) {
    if (error instanceof WorkflowError) return Response.json({ error: error.message }, { status: error.status, headers });
    return Response.json({ error: "The upload could not be saved. Try again." }, { status: 500, headers });
  }
}
