"use server";

import { revalidatePath } from "next/cache";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";
import { addLedgerVariance, addVariance, approveFinanceVersion, assignVariance, createFinanceVersion, decideSpend, importLedger,
  installFinance, reconcileSpend, requestSpend, resolveVariance, signClose, submitFinanceVersion } from "@/lib/finance";

export type FinanceOperation = "import" | "version" | "submit-version" | "approve-version" | "variance" | "assign-variance" | "resolve-variance" |
  "spend" | "decide-spend" | "reconcile-spend" | "close";

export async function installFinanceTools(domainId: string) {
  const actor = await requireActor();
  try {
    const result = installFinance(actor, domainId);
    revalidatePath(`/modules/${domainId}`);
    revalidatePath("/tools");
    return { success: result.changed ? "Finance tools added to this department." : "Finance tools are already here." };
  } catch (error) { return { error: error instanceof WorkflowError ? error.message : "Finance setup could not be completed." }; }
}

export async function saveLedgerVariance(domainId: string, input: unknown): Promise<{ id: string } | { error: string }> {
  const actor = await requireActor();
  try {
    const id = addLedgerVariance(actor, domainId, input);
    revalidatePath(`/finance/${domainId}`);
    return { id };
  } catch (error) {
    return { error: error instanceof WorkflowError ? error.message : "The variance review could not be saved. Try again." };
  }
}

export async function financeMutation(domainId: string, operation: FinanceOperation, data: Record<string, string>) {
  const actor = await requireActor();
  try {
    switch (operation) {
      case "import": importLedger(actor, domainId, data.filename, data.text); break;
      case "version": createFinanceVersion(actor, domainId, data.kind as "budget" | "forecast", data.label, data.text); break;
      case "submit-version": submitFinanceVersion(actor, domainId, data.id); break;
      case "approve-version": approveFinanceVersion(actor, domainId, data.id); break;
      case "variance": addVariance(actor, domainId, data); break;
      case "assign-variance": assignVariance(actor, domainId, data.id, data.assigneeId); break;
      case "resolve-variance": resolveVariance(actor, domainId, data.id, data.evidence); break;
      case "spend": requestSpend(actor, domainId, data); break;
      case "decide-spend": decideSpend(actor, domainId, data.id, data.decision as "approved" | "declined", data.note); break;
      case "reconcile-spend": reconcileSpend(actor, domainId, data.id, data.journal); break;
      case "close": signClose(actor, domainId, data.period, data.note); break;
      default: return { error: "Choose a supported Finance action." };
    }
    revalidatePath(`/finance/${domainId}`);
    return { success: "Saved with a recorded history." };
  } catch (error) {
    return { error: error instanceof WorkflowError ? error.message : "This Finance action could not be completed." };
  }
}
