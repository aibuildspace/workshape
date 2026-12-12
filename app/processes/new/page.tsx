import Link from "next/link";
import { notFound } from "next/navigation";
import { ProcessEditor } from "@/components/editor";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { Shell } from "@/components/shell";
import { appRegisterReturn } from "@/lib/app-register";
import { departmentBackHref, departmentContext } from "@/lib/department-navigation";
import { draftFromTemplate } from "@/lib/process-templates";
import { requireActor } from "@/lib/web-auth";
import { hrAccounts, listDomains } from "@/lib/workflow";

export default async function NewProcessPage({ searchParams }: PageProps<"/processes/new">) {
  const actor = await requireActor();
  if (actor.role !== "function_owner") notFound();
  const context = await searchParams;
  const { start, template, module } = context;
  const department = listDomains().find((item) => item.id === module);
  if (module !== undefined && !department) notFound();
  const aiAvailable = aiProviderAvailable();
  const startMode = start === "import" ? "import" : start === "ai" && aiAvailable ? "ai" : "template";
  const templateId = startMode === "template" && typeof template === "string" ? template : "";
  const draft = draftFromTemplate(templateId);
  const register = appRegisterReturn(context);
  const backHref = department ? departmentBackHref(department.id, "apps", context) : register?.href ?? "/processes";
  return <Shell actor={actor} section="processes">
    <Link className="text-link back-link" href={backHref}>← {department?.name ?? register?.label ?? "App register"}</Link>
    <ProcessEditor key={`${department?.id ?? ""}:${draft ? templateId : startMode}`}
      initial={{ id: null, revision: 0, draft: draft ?? { name: "", purpose: "", fields: [], escalation: null },
      ownerId: actor.id, hrReviewerId: "", questions: [] }} accounts={hrAccounts()} canPublish
      aiAvailable={aiAvailable} publishedVersion={null}
      returnTo={department ? { from: "department", context: departmentContext(context) } : register}
      ownershipEvents={[]} questionHistory={[]} questionAssignments={[]}
      initialStartMode={startMode} initialTemplate={draft ? templateId : null} initialDomainId={department?.id} />
  </Shell>;
}
