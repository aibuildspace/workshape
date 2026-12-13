import { notFound, redirect } from "next/navigation";
import { departmentSettingsHref } from "@/lib/department-navigation";
import { requireActor } from "@/lib/web-auth";
import { domainSettings, WorkflowError } from "@/lib/workflow";

export default async function DomainSettingsPage({ params }: PageProps<"/processes/domains/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  try { domainSettings(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  redirect(departmentSettingsHref(id, "members"));
}
