"use server";
import { revalidatePath } from "next/cache";
import { submitRecruitmentApplication } from "@/lib/recruitment";
import { WorkflowError } from "@/lib/workflow";

export async function applyForRole(domainId: string, roleId: string, input: unknown) {
  try {
    const result = submitRecruitmentApplication(domainId, roleId, input);
    revalidatePath(`/recruitment/${domainId}`, "layout");
    return result;
  } catch (error) { return { error: error instanceof WorkflowError ? error.message : "Your application could not be saved. Your details are still here; try again.",
    stale: error instanceof WorkflowError && error.status === 409 }; }
}
