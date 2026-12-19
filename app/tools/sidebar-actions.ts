"use server";

import { requireActor } from "@/lib/web-auth";
import { changeSidebar, sidebarChange, sidebarSettings } from "@/lib/sidebar";
import { WorkflowError } from "@/lib/workflow";

export async function loadSidebarEditor() {
  const actor = await requireActor();
  return sidebarSettings(actor, true);
}

export async function updateSidebar(raw: unknown) {
  const actor = await requireActor();
  const parsed = sidebarChange.safeParse(raw);
  if (!parsed.success) return { error: "Check the sidebar settings." };
  try {
    changeSidebar(actor, parsed.data);
    return { error: null };
  } catch (error) {
    return { error: error instanceof WorkflowError ? error.message : "Could not save your sidebar. Try again." };
  }
}
