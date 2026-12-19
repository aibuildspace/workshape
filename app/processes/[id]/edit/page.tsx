import Link from "next/link";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { appRegisterReturn } from "@/lib/app-register";
import { departmentBackHref, departmentBackLabel, departmentContext } from "@/lib/department-navigation";
import { notFound } from "next/navigation";
import { formatTimestamp } from "@/components/case-display";
import { ProcessEditor } from "@/components/editor";
import { Shell } from "@/components/shell";
import { requireActor } from "@/lib/web-auth";
import { editableProcess, hrAccounts, ownershipHistory, processDomainAssignments, processQuestionAssignments, processQuestionHistory, publishedProcess, serviceEditor, WorkflowError } from "@/lib/workflow";

export default async function EditProcessPage({ params, searchParams }: PageProps<"/processes/[id]/edit">) {
  const actor = await requireActor();
  const { id } = await params;
  const context = await searchParams;
  const { from, saved } = context;
  let record;
  try { record = editableProcess(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const { publishedVersion, hasChanges, ...initial } = record;
  const published = publishedVersion ? publishedProcess(id) : undefined;
  const departmentId = processDomainAssignments([id]).get(id);
  const register = appRegisterReturn(context, id);
  const backHref = from === "manage" ? `/manage/${id}` : register?.href ??
    (departmentId ? departmentBackHref(departmentId, "apps", { ...context, departmentView: context.departmentView ?? "apps" }) : "/processes");
  const backLabel = from === "manage" ? "Process health" : register?.label ?? departmentBackLabel(context, "Request forms");
  return <Shell actor={actor} section={from === "manage" ? "manage" : "processes"}>
    <Link className="text-link back-link" href={backHref}>← {backLabel}</Link>
    <ProcessEditor initial={initial} accounts={hrAccounts()} canPublish={actor.role === "function_owner"}
      aiAvailable={aiProviderAvailable()} service={initial.draft.service ? serviceEditor(actor, id) : undefined}
      returnTo={register ?? (departmentId ? { from: "department", context: departmentContext(context) } : undefined)}
      publishedVersion={publishedVersion} published={published} hasSavedChanges={hasChanges}
      initialNotice={saved === "published" && publishedVersion ? `Version ${publishedVersion} is published.` :
        saved === "draft" ? "Draft saved." : ""}
      ownershipEvents={ownershipHistory(actor, id).map((event) => ({ ...event, when: formatTimestamp(event.changedAt) }))}
      questionHistory={processQuestionHistory(actor, id).map((event) => ({ ...event, when: formatTimestamp(event.resolvedAt) }))}
      questionAssignments={processQuestionAssignments(actor, id).map((assignment) => ({ ...assignment,
        expired: assignment.expiresAt <= new Date().toISOString() }))} />
  </Shell>;
}
