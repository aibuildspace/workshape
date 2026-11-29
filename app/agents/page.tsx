import { redirect } from "next/navigation";
import { requireActor } from "@/lib/web-auth";

export default async function AgentsPage() {
  await requireActor();
  redirect("/modules");
}
