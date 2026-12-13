import { addRecruitmentCandidateCv, previewRecruitmentCv, requireRecruiter } from "@/lib/recruitment";
import { currentActor } from "@/lib/web-auth";
import { allowsWebMutation } from "@/lib/web-origin";
import { WorkflowError } from "@/lib/workflow";
import { revalidatePath } from "next/cache";
const headers = { "Cache-Control": "no-store" };
export async function POST(request: Request, { params }: RouteContext<"/api/recruitment/[id]/cv">) {
  const actor = await currentActor();
  if (!actor) return Response.json({ error: "Sign in again to add a CV." }, { status: 401, headers });
  if (!allowsWebMutation(request)) return new Response(null, { status: 403, headers });
  try {
    const { id } = await params; requireRecruiter(actor, id);
    if (Number(request.headers.get("content-length")) > 6_000_000) throw new WorkflowError("Choose a CV up to 5 MB.", 413);
    const data = await request.formData(); const file = data.get("file");
    if (!(file instanceof File)) throw new WorkflowError("Choose a PDF or Word CV.");
    if (data.get("operation") === "preview") return Response.json(await previewRecruitmentCv(actor, id, file), { headers });
    if (data.get("operation") !== "save") throw new WorkflowError("Read and review the CV before saving.");
    const raw = JSON.parse(String(data.get("candidate")));
    const saved = await addRecruitmentCandidateCv(actor, id, raw, file, String(data.get("digest")));
    revalidatePath(`/recruitment/${id}`, "layout");
    return Response.json(saved, { headers });
  } catch (error) { return Response.json({ error: error instanceof WorkflowError ? error.message : "The CV could not be read or saved. Keep your draft and try again." },
    { status: error instanceof WorkflowError ? error.status : 400, headers }); }
}
