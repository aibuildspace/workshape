"use server";

import { revalidatePath } from "next/cache";
import { configurePayrollAccounts, connectPayroll, createPayrollBatch, processPayrollPayment, submitPayrollBatch } from "@/lib/payroll";
import { components } from "@/lib/payroll-posting";
import { z } from "zod";
import { toolContext, withToolContext, type ToolContext } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { withWorkOrigin, type WorkOrigin } from "@/lib/work-navigation";
import { workReturn } from "@/lib/work-queue";
import { WorkflowError } from "@/lib/workflow";

export async function savePayroll(
  domainId: string, operation: "connect" | "create" | "batch" | "payment" | "mapping", batchId: string | null,
  navigation: ToolContext, origin: WorkOrigin | undefined, form: FormData,
): Promise<{ href: string } | { error: string }> {
  const actor = await requireActor();
  if (!z.uuid().safeParse(domainId).success || (batchId!==null && !z.uuid().safeParse(batchId).success))
    return {error:"Check the department and batch."};
  const details = { payDate: form.get("payDate"), payees: form.get("payees"), amount: form.get("amount") };
  const revision = Number(form.get("revision"));
  let selected = batchId;
  try {
    switch (operation) {
      case "mapping":
        configurePayrollAccounts(actor,domainId,{country:form.get("country"),currency:form.get("currency"),
          entity:form.get("entity"),costCenter:form.get("costCenter"),base:Number(form.get("base")),
          accounts:Object.fromEntries(components.map(key=>[key,form.get("gl-"+key)]))});
        break;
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
          bankAmount:form.get("bankAmount") ?? undefined,
        } : action === "prepare" ? {action,revision,mapId:Number(form.get("mapId")),rate:form.get("rate")}
          : action === "reverse" ? {action,revision,reason:form.get("reason"),date:form.get("date")}
          : action === "return" ? { action, revision, reason: form.get("reason") } : { action, revision });
        break;
      }
      default: return { error: "Choose a supported payroll action." };
    }
    revalidatePath("/payroll/[id]", "page");
    revalidatePath("/finance/[id]/payroll", "page");
    revalidatePath("/finance/[id]", "page");
    revalidatePath("/team/[id]", "page");
    revalidatePath("/work");
    revalidatePath("/");
    const base = operation === "payment" || operation === "mapping" ? `/finance/${domainId}/payroll` : `/payroll/${domainId}`;
    const selection = selected ? `?${new URLSearchParams({ batch: selected })}` : "";
    return { href: withWorkOrigin(withToolContext(base + selection, toolContext(navigation ?? {})), workReturn(origin ?? {})?.origin) };
  } catch (error) {
    return { error: error instanceof WorkflowError ? error.message : "The payroll update could not be saved." };
  }
}
