"use server";

import { revalidatePath } from "next/cache";
import { connectPayroll, createPayrollBatch, processPayrollPayment, submitPayrollBatch } from "@/lib/payroll";
import { toolContext, withToolContext, type ToolContext } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { withWorkOrigin, type WorkOrigin } from "@/lib/work-navigation";
import { workReturn } from "@/lib/work-queue";
import { WorkflowError } from "@/lib/workflow";

export async function savePayroll(
  domainId: string, operation: "connect" | "create" | "batch" | "payment", batchId: string | null,
  navigation: ToolContext, origin: WorkOrigin | undefined, form: FormData,
): Promise<{ href: string } | { error: string }> {
  const actor = await requireActor();
  const details = { payDate: form.get("payDate"), payees: form.get("payees"), amount: form.get("amount") };
  const revision = Number(form.get("revision"));
  let selected = batchId;
  try {
    switch (operation) {
      case "connect":
        connectPayroll(actor, domainId, { financeId: form.get("financeId"), reviewerId: form.get("reviewerId"), revision });
        break;
      case "create":
        selected = createPayrollBatch(actor, domainId, { ...details, sourceRef: form.get("sourceRef") });
        break;
      case "batch":
        if (!batchId || !["save", "send"].includes(String(form.get("intent")))) return { error: "Choose Save draft or Send to Finance." };
        submitPayrollBatch(actor, domainId, batchId, { ...details, revision, send: form.get("intent") === "send" });
        break;
      case "payment": {
        if (!batchId) return { error: "Choose a payroll batch." };
        const action = form.get("intent");
        processPayrollPayment(actor, domainId, batchId, action === "record" ? {
          action, revision, paymentRef: form.get("paymentRef"), paidDate: form.get("paidDate"), amount: form.get("amount"),
        } : action === "return" ? { action, revision, reason: form.get("reason") } : { action, revision });
        break;
      }
      default: return { error: "Choose a supported payroll action." };
    }
    revalidatePath("/payroll/[id]", "page");
    revalidatePath("/finance/[id]/payroll", "page");
    revalidatePath("/work");
    revalidatePath("/");
    const base = operation === "payment" ? `/finance/${domainId}/payroll` : `/payroll/${domainId}`;
    const selection = selected ? `?${new URLSearchParams({ batch: selected })}` : "";
    return { href: withWorkOrigin(withToolContext(base + selection, toolContext(navigation ?? {})), workReturn(origin ?? {})?.origin) };
  } catch (error) {
    return { error: error instanceof WorkflowError ? error.message : "The payroll update could not be saved." };
  }
}
