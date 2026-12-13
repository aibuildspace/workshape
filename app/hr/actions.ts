"use server";

import { revalidatePath } from "next/cache";
import { cancelLifecyclePlan, changeLifecycleTask, createLifecyclePlan } from "@/lib/hr-lifecycle";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export async function lifecycleMutation(domainId: string, operation: "create" | "task" | "cancel", data: unknown) {
  const actor = await requireActor();
  try {
    let id: string | undefined;
    if (operation === "create") id = createLifecyclePlan(actor, domainId, data);
    else if (operation === "task") changeLifecycleTask(actor, domainId, data);
    else if (operation === "cancel" && typeof data === "string") cancelLifecyclePlan(actor, domainId, data);
    else return { error: "Choose a supported HR action." };
    revalidatePath(`/hr/${domainId}`);
    revalidatePath("/work");
    revalidatePath("/");
    return { id };
  } catch (error) {
    return { error: error instanceof WorkflowError ? error.message : "The HR update could not be saved. Try again." };
  }
}
