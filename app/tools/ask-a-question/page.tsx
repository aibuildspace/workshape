import { notFound, redirect } from "next/navigation";
import { assistantEnabled } from "@/lib/assistant-settings";
import { requireActor } from "@/lib/web-auth";

// Keep existing shortcuts and bookmarks pointing at the same assistant conversation.
export default async function AskPage() {
  await requireActor();
  if (!assistantEnabled()) notFound();
  redirect("/");
}
