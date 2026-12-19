"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireActor } from "@/lib/web-auth";
import { changeHandoff, handoffCommand } from "@/lib/tool-handoffs";
import { resourceChange, saveResourceChange } from "@/lib/operations-tools";
import { projectChange, saveProjectChange } from "@/lib/projects";
import { workplaceChange, saveWorkplaceChange } from "@/lib/workplace-tools";
import { suggestRegisterEntries } from "@/lib/register-ai";
import { registerToolIds, type RegisterToolId } from "@/lib/tool-adapters";
import { addDocumentComment, changeTeamAction, createTeamAction, reviewDocumentVersion,
  confirmDocumentCurrent, createRegisterEntry, setDocumentArchived, updateDocumentMetadata, updateRegisterEntry } from "@/lib/team-tools";
import { WorkflowError } from "@/lib/workflow";

export async function reviewToolHandoff(raw: unknown) {
  const actor = await requireActor();
  const parsed = handoffCommand.safeParse(raw);
  if (!parsed.success) return { error: "Check the draft fields, amounts and dates." };
  const { source, operation } = parsed.data;
  try {
    const saved = changeHandoff(actor, parsed.data);
    revalidatePath(source.kind === "incident" ? `/cases/${source.id}` : `/team/${source.domainId}`);
    if (operation === "confirm" && source.kind === "incident") {
      revalidatePath(`/team/${source.domainId}`);
      revalidatePath("/work");
    }
    if (operation === "confirm" && source.kind === "stock") revalidatePath("/finance/[id]", "page");
    return { saved };
  } catch (error) {
    return { error: error instanceof WorkflowError ? error.message : "Could not save this handoff. Try again." };
  }
}

export async function saveProjectRecord(domainId: string, input: unknown) {
  const actor = await requireActor();
  if (!z.uuid().safeParse(domainId).success || !projectChange.safeParse(input).success)
    return { error: "Check the name, assignee, dates and text lengths." };
  try {
    const saved = saveProjectChange(actor, domainId, input);
    revalidatePath(`/team/${domainId}`);
    revalidatePath("/work");
    revalidatePath("/");
    return { error: null, ...saved };
  } catch (error) {
    return { error: error instanceof WorkflowError ? error.message : "Could not save the change. Try again." };
  }
}

export async function saveWorkplaceRecord(domainId: string, input: unknown) {
  const actor = await requireActor();
  if (!z.uuid().safeParse(domainId).success || !workplaceChange.safeParse(input).success)
    return { error: "Check the required fields, dates, quantities and text lengths." };
  try {
    const { id } = saveWorkplaceChange(actor, domainId, input);
    revalidatePath(`/team/${domainId}`);
    return { error: null, id };
  } catch (error) { return { error: error instanceof WorkflowError ? error.message : "This record could not be saved." }; }
}

export async function saveOperationsChange(domainId: string, input: unknown) {
  const actor = await requireActor();
  if (!z.uuid().safeParse(domainId).success || !resourceChange.safeParse(input).success)
    return { error: "Check the required fields, dates and text lengths." };
  try {
    saveResourceChange(actor, domainId, input);
    revalidatePath(`/team/${domainId}`);
    return { error: null };
  } catch (error) { return { error: error instanceof WorkflowError ? error.message : "This record could not be saved." }; }
}

const registerTarget = z.object({ domainId: z.uuid(), toolId: z.enum(registerToolIds) });

export async function saveRegisterChange(domainId: string, toolId: RegisterToolId, operation: "create" | "update", input: unknown) {
  const actor = await requireActor();
  if (!registerTarget.safeParse({ domainId, toolId }).success) return { error: "Choose an available tool." };
  try {
    if (operation === "create") createRegisterEntry(actor, domainId, toolId, input);
    else if (operation === "update") updateRegisterEntry(actor, domainId, toolId, input);
    else return { error: "Choose a supported action." };
    revalidatePath(`/team/${domainId}`);
    return { error: null };
  } catch (error) { return { error: error instanceof WorkflowError ? error.message : "This entry could not be saved." }; }
}

export async function suggestFromNotes(domainId: string, toolId: RegisterToolId, notes: string) {
  const actor = await requireActor();
  if (!registerTarget.safeParse({ domainId, toolId }).success) return { error: "Choose an available tool." };
  try {
    return { suggestions: await suggestRegisterEntries(actor, domainId, toolId, notes, AbortSignal.timeout(40_000)) };
  } catch (error) {
    return { error: error instanceof WorkflowError ? error.message : "AI could not read these notes. Try again or enter the details manually." };
  }
}

export async function teamMutation(domainId: string, operation: "create-action" | "change-action" |
  "comment" | "review-document" | "document-metadata" | "document-archive" | "confirm-document",
  input: Record<string, unknown>) {
  const actor = await requireActor();
  try {
    let createdId: string | undefined;
    if (operation === "create-action") createdId = createTeamAction(actor, domainId, input).id;
    else if (operation === "change-action") changeTeamAction(actor, domainId, input);
    else if (operation === "comment") addDocumentComment(actor, domainId, input);
    else if (operation === "review-document") reviewDocumentVersion(actor, domainId, input);
    else if (operation === "document-metadata") updateDocumentMetadata(actor, domainId, input);
    else if (operation === "document-archive") setDocumentArchived(actor, domainId, input);
    else if (operation === "confirm-document") confirmDocumentCurrent(actor, domainId, input);
    else return { error: "Choose a supported action." };
    revalidatePath(`/team/${domainId}`);
    if (operation !== "comment") {
      revalidatePath("/work");
      revalidatePath("/");
    }
    return { success: "Saved with a recorded history.", createdId };
  } catch (error) { return { error: error instanceof WorkflowError ? error.message : "This change could not be saved." }; }
}
