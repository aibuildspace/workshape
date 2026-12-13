"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/lib/web-auth";
import { addDocumentComment, changeTeamAction, createTeamAction, reviewDocumentVersion,
  confirmDocumentCurrent, setDocumentArchived, updateDocumentMetadata } from "@/lib/team-tools";
import { WorkflowError } from "@/lib/workflow";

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
