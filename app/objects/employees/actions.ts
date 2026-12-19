"use server";

import { revalidatePath } from "next/cache";
import { applyJobTitles, applyReportingLine, reportingChange, titleBatch } from "@/lib/organisation";
import { currentWebSession } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export async function saveChatTitles(raw: unknown) {
  const session = await currentWebSession();
  const parsed = titleBatch.safeParse(raw);
  if (!session || session.impersonating || session.actor.role !== "function_owner" ||
      !parsed.success || session.actor.id !== parsed.data.actorId)
    return {error: "Check your account and the proposed titles. Only the HR function owner can apply changes."};
  try {
    const result = applyJobTitles(session.actor, parsed.data);
    revalidatePath("/objects/employees");
    revalidatePath("/tools/organisation-chart");
    return result;
  } catch (error) {
    return {error: error instanceof WorkflowError ? error.message : "Couldn’t verify the changes. Check the Employee list before retrying."};
  }
}

export async function saveChatManager(raw: unknown) {
  const session = await currentWebSession();
  const parsed = reportingChange.safeParse(raw);
  if (!session || session.impersonating || session.actor.role !== "function_owner" ||
      !parsed.success || session.actor.id !== parsed.data.actorId)
    return {error: "Check your account. Only the HR function owner can apply reporting changes."};
  try {
    const result = applyReportingLine(session.actor, parsed.data);
    revalidatePath("/objects/employees");
    revalidatePath("/tools/organisation-chart");
    return result;
  } catch (error) {
    return {error: error instanceof WorkflowError ? error.message : "Couldn’t verify the change. Check the Employee list before retrying."};
  }
}
