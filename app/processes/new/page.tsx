import Link from "next/link";
import { notFound } from "next/navigation";
import { ProcessEditor } from "@/components/editor";
import { Shell } from "@/components/shell";
import { draftFromTemplate } from "@/lib/process-templates";
import { requireActor } from "@/lib/web-auth";
import { hrAccounts } from "@/lib/workflow";

export default async function NewProcessPage({ searchParams }: PageProps<"/processes/new">) {
  const actor = await requireActor();
  if (actor.role !== "function_owner") notFound();
  const { start, template } = await searchParams;
  const aiAvailable = Boolean(process.env.OPENAI_API_KEY);
  const startMode = start === "import" ? "import" : start === "ai" && aiAvailable ? "ai" : "template";
  const templateId = startMode === "template" && typeof template === "string" ? template : "";
  const draft = draftFromTemplate(templateId);
  return <Shell actor={actor} section="processes">
    <Link className="text-link back-link" href="/processes">← Apps</Link>
    <ProcessEditor key={draft ? templateId : startMode}
      initial={{ id: null, revision: 0, draft: draft ?? { name: "", purpose: "", fields: [], escalation: null },
      ownerId: actor.id, hrReviewerId: "", questions: [] }} accounts={hrAccounts()} canPublish
      aiAvailable={aiAvailable} publishedVersion={null}
      ownershipEvents={[]} questionHistory={[]} questionAssignments={[]}
      initialStartMode={startMode} initialTemplate={draft ? templateId : null} />
  </Shell>;
}
