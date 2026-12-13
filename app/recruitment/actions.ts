"use server";
import { revalidatePath } from "next/cache";
import { addRecruitmentCandidate, assignRecruitmentHiringManager, importRecruitmentCsv, previewRecruitmentCsv, publishRecruitmentRole,
  requestRecruitmentReview, requireRecruiter, reviewRecruitmentCandidate, saveRecruitmentDesign, saveRecruitmentRole, updateRecruitmentCandidate } from "@/lib/recruitment";
import { setRecruitmentToolRole } from "@/lib/tool-roles";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export async function recruitmentMutation(domainId: string, operation: "role" | "publish" | "close" | "candidate" | "update" | "design" | "tool-role" | "assign-manager" | "request-review" | "manager-review", raw: unknown) {
  const actor = await requireActor();
  try {
    let id: string | undefined;
    if (operation === "role") id = saveRecruitmentRole(actor, domainId, raw).id;
    else if (operation === "candidate") id = addRecruitmentCandidate(actor, domainId, raw).id;
    else if (operation === "design") saveRecruitmentDesign(actor, domainId, raw);
    else if (operation === "tool-role") setRecruitmentToolRole(actor, domainId, raw);
    else if (operation === "assign-manager") assignRecruitmentHiringManager(actor, domainId, raw);
    else if ((operation === "request-review" || operation === "manager-review") && raw && typeof raw === "object" && "id" in raw && typeof raw.id === "string" && "input" in raw) {
      if (operation === "request-review") requestRecruitmentReview(actor, domainId, raw.id, raw.input);
      else reviewRecruitmentCandidate(actor, domainId, raw.id, raw.input);
    }
    else if (operation === "update" && raw && typeof raw === "object" && "id" in raw && typeof raw.id === "string" && "input" in raw)
      updateRecruitmentCandidate(actor, domainId, raw.id, raw.input);
    else if ((operation === "publish" || operation === "close") && raw && typeof raw === "object" && "id" in raw &&
      typeof raw.id === "string" && "revision" in raw && typeof raw.revision === "number")
      publishRecruitmentRole(actor, domainId, raw.id, raw.revision, operation === "close");
    else return { error: "Choose a supported recruitment action." };
    revalidatePath(`/recruitment/${domainId}`, "layout");
    revalidatePath(`/careers/${domainId}`, "layout");
    revalidatePath("/work"); revalidatePath("/");
    return { id, saved: true };
  } catch (error) { return { error: error instanceof WorkflowError ? error.message : "This recruitment update could not be saved. Try again." }; }
}

export async function recruitmentCsvAction(domainId: string, mode: "preview" | "import", form: FormData) {
  const actor = await requireActor();
  try {
    requireRecruiter(actor, domainId);
    const file = form.get("file");
    if (!(file instanceof File) || !/\.csv$/i.test(file.name) || !file.size || file.size > 500_000)
      return { error: "Choose a nonempty candidate CSV up to 500 KB." };
    const text = await file.text(); const roleId = String(form.get("roleId"));
    if (mode === "preview") return { preview: previewRecruitmentCsv(actor, domainId, roleId, text) };
    if (mode !== "import") return { error: "Review the CSV before importing." };
    const result = importRecruitmentCsv(actor, domainId, { roleId, text, digest: String(form.get("digest")) });
    revalidatePath(`/recruitment/${domainId}`, "layout");
    return { result };
  } catch (error) { return { error: error instanceof WorkflowError ? error.message : "The CSV could not be imported. Your file is still selected; try again." }; }
}
