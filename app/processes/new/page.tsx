import Link from "next/link";
import { notFound } from "next/navigation";
import { ProcessEditor } from "@/components/editor";
import { Shell } from "@/components/shell";
import { draftFromTemplate } from "@/lib/process-templates";
import { requireActor } from "@/lib/web-auth";
import { hrAccounts, listDomains } from "@/lib/workflow";

export default async function NewProcessPage({ searchParams }: PageProps<"/processes/new">) {
  const actor = await requireActor();
  if (actor.role !== "function_owner") notFound();
  const { start, template, module } = await searchParams;
  const department = listDomains().find((item) => item.id === module);
  if (module !== undefined && !department) notFound();
  const aiAvailable = Boolean(process.env.OPENAI_API_KEY);
  const startMode = start === "import" ? "import" : start === "ai" && aiAvailable ? "ai" : "template";
  const templateId = startMode === "template" && typeof template === "string" ? template : "";
  const draft = draftFromTemplate(templateId);
  return <Shell actor={actor} section="processes">
    <Link className="text-link back-link" href={department ? `/modules/${department.id}` : "/processes"}>← {department?.name ?? "App register"}</Link>
    <ProcessEditor key={`${department?.id ?? ""}:${draft ? templateId : startMode}`}
      initial={{ id: null, revision: 0, draft: draft ?? { name: "", purpose: "", fields: [], escalation: null },
      ownerId: actor.id, hrReviewerId: "", questions: [] }} accounts={hrAccounts()} canPublish
      aiAvailable={aiAvailable} publishedVersion={null}
      ownershipEvents={[]} questionHistory={[]} questionAssignments={[]}
      initialStartMode={startMode} initialTemplate={draft ? templateId : null} initialDomainId={department?.id} />
  </Shell>;
}
