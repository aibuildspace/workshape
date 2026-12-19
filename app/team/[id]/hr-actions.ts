"use server";

import { z } from "zod";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/lib/web-auth";
import { changeHR, previewPay } from "@/lib/hris";
import { hrCommand, period } from "@/lib/hris-fields";
import { checkReference, excerptInput, sourceInput, suggestRules } from "@/lib/hris-references";
import { WorkflowError } from "@/lib/workflow";

const message = (error: unknown) => error instanceof WorkflowError ? error.message : "Unable to complete this action. Try again or enter the details manually.";
export async function saveHR(id: string, raw: unknown) {
  const actor = await requireActor();
  if (!z.uuid().safeParse(id).success || !hrCommand.safeParse(raw).success)
    return { error: "Check required fields, dates, currency, source URL and amounts." };
  try {
    changeHR(actor,id,raw);
    revalidatePath("/team/" + id);
    revalidatePath("/work");
    revalidatePath("/");
    revalidatePath("/payroll/" + id);
    return { error: null };
  } catch (error) { return { error: message(error) }; }
}

export async function reviewPay(id: string, raw: unknown) {
  const actor = await requireActor();
  if (!z.uuid().safeParse(id).success || !period.safeParse(raw).success) return { error: "Check dates and deductions." };
  try { return { result: previewPay(actor,id,raw) }; } catch (error) { return { error: message(error) }; }
}

export async function readReference(id: string, raw: unknown) {
  const actor = await requireActor();
  if (!z.uuid().safeParse(id).success || !sourceInput.safeParse(raw).success) return { error: "Check the region and year." };
  try { return { result: await checkReference(actor,id,raw) }; } catch (error) { return { error: message(error) }; }
}

export async function extractRules(id: string, raw: unknown) {
  const actor = await requireActor();
  if (!z.uuid().safeParse(id).success || !excerptInput.safeParse(raw).success) return { error: "Check the region and enter at least 10 characters." };
  try { return { result: await suggestRules(actor,id,raw,AbortSignal.timeout(40000)) }; } catch (error) { return { error: message(error) }; }
}
