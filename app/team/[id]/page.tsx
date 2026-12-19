import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { ActionTracker, DocumentReview, TeamActionDetail } from "@/components/team-workspace";
import { OperationsWorkspace } from "@/components/operations-workspace";
import { operationsWorkspace } from "@/lib/operations-tools";
import { WorkplaceTools } from "@/components/workplace-tools";
import { workplaceWorkspace } from "@/lib/workplace-tools";
import { HRIS } from "@/components/hris";
import { hrWorkspace } from "@/lib/hris";
import { ProjectWorkspace } from "@/components/project-workspace";
import { projectWorkspace } from "@/lib/projects";
import { TeamRegister } from "@/components/team-register";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { moduleDetail } from "@/lib/module-setup";
import { actionWorkspace, documentWorkspace, registerWorkspace } from "@/lib/team-tools";
import { readDeskFilters, readDocumentList, teamViews } from "@/lib/team-views";
import { operationsToolIds, registerToolIds, workplaceToolIds } from "@/lib/tool-adapters";
import { libraryToolManifest } from "@/lib/tool-manifests";
import { toolBack, toolContext, withToolContext } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { withWorkOrigin } from "@/lib/work-navigation";
import { workReturn } from "@/lib/work-queue";
import { WorkflowError } from "@/lib/workflow";

const tabNames = { actions: "Actions", documents: "Review", registry: "Registry", decisions: "Decisions", risks: "Risks",
  service: "Service desk", assets: "Assets", suppliers: "Suppliers", bookings: "Bookings", stock: "Stock", knowledge: "Knowledge", projects: "Projects", hris: "HRIS" };

export default async function TeamPage({ params, searchParams }: PageProps<"/team/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const query = await searchParams;
  let module;
  try { module = moduleDetail(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const installed = (Object.keys(teamViews) as (keyof typeof teamViews)[])
    .filter((id) => module.tools.some((item) => item.id === id));
  const defaultTool = installed.includes("document-registry") ? "document-registry" : installed[0];
  const toolId = query.view === undefined ? defaultTool : installed.find((id) => teamViews[id] === query.view);
  if (!toolId) notFound();
  const view = teamViews[toolId];
  const registerId = registerToolIds.find((id) => id === toolId);
  const operationId = operationsToolIds.find((id) => id === toolId);
  const workplaceId = workplaceToolIds.find((id) => id === toolId);
  const manifest = libraryToolManifest(toolId);
  if (view === "actions" && query.action !== undefined && typeof query.action !== "string") notFound();
  const actionId = view === "actions" && typeof query.action === "string" ? query.action : undefined;
  const documentId = typeof query.document === "string" ? query.document : undefined;
  const work = workReturn(query);
  let detail;
  try {
    if (view === "hris") detail = hrWorkspace(actor,id,query.day,query.employee);
    else if (view === "projects") detail = projectWorkspace(actor, id, query.project, query.task);
    else if (workplaceId) detail = workplaceWorkspace(actor, id, workplaceId);
    else if (operationId) detail = operationsWorkspace(actor, id, operationId);
    else if (registerId) detail = registerWorkspace(actor, id, registerId);
    else if (view === "actions") detail = actionWorkspace(actor, id, actionId);
    else detail = documentWorkspace(actor, id, documentId, readDocumentList(query.q, query.status, view === "registry"));
  }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const focusedDocument = work && documentId && "selected" in detail ? detail.selected : null;
  const clientDetail = JSON.parse(JSON.stringify(focusedDocument ? { ...detail, documents: [] } : detail)) as typeof detail;
  const navigation = toolContext(query);
  const source = toolBack(query, module);
  const back = work ?? source;
  const focusedAction = actionId !== undefined && "actions" in clientDetail ? clientDetail.actions[0] : undefined;
  const toolName = manifest.name;
  const focusedTitle = focusedAction?.title ?? focusedDocument?.title;
  const completionBack = work ? { href: work.href, label: `Back to ${work.label === "Work queue" ? "work queue" : work.label}` } : undefined;
  const browseHref = withWorkOrigin(withToolContext(`/team/${id}?${new URLSearchParams({ view })}`, navigation), work?.origin);
  const linkTo = (tab: typeof teamViews[keyof typeof teamViews]) => {
    const params = new URLSearchParams({ view: tab });
    if ((tab === "documents" || tab === "registry") && "selected" in detail) {
      if (detail.selected) params.set("document", detail.selected.id);
      const list = readDocumentList(detail.listOptions?.query, detail.listOptions?.filter, tab === "registry");
      if (list.query) params.set("q", list.query);
      if (list.filter) params.set("status", list.filter);
    }
    return withWorkOrigin(withToolContext(`/team/${id}?${params}`, navigation), work?.origin);
  };
  return <Shell actor={actor} section={work ? work.origin.from === "home" ? "home" : "work" : source.section}>
    <header className="workspace-heading"><div><Link className="text-link back-link" href={back.href}>← {back.label}</Link>
      <h1>{focusedTitle ?? toolName}</h1>
      <p>{focusedTitle ? `${toolName} · ${module.name}` : registerId || operationId || workplaceId || view === "projects" || view === "hris" ? `${module.name} · ${manifest.description}` : view === "actions" ?
        "Assign work and keep its completion history." : view === "registry" ?
        "Find documents, track ownership and review dates, and keep every version together." :
        "Compare document versions, comment, and record a review decision."}</p></div>
      {(focusedAction || focusedDocument) && <Link className="button button-secondary" href={browseHref}>
        {focusedAction ? "All actions" : "All documents"}</Link>}
    </header>
    {!focusedAction && !focusedDocument && installed.length > 1 && <nav className="library-nav" aria-label="Department tools">
      {installed.map((id) => <Link key={id} aria-current={toolId === id ? "page" : undefined}
        href={linkTo(teamViews[id])}>{tabNames[teamViews[id]]}</Link>)}
    </nav>}
    {"hris" in clientDetail ? <HRIS key={id} data={clientDetail} href={browseHref} tab={typeof query.tab === "string" ? query.tab : ""}
      aiAvailable={clientDetail.admin !== null && aiProviderAvailable()} /> :
      "project" in clientDetail ? <ProjectWorkspace key={clientDetail.project?.id ?? id} detail={clientDetail}
      browseHref={browseHref} labels={manifest.workflow.states} /> :
      "workplace" in clientDetail ? <WorkplaceTools key={`${id}:${view}`} detail={clientDetail} /> :
      "entries" in clientDetail ? <TeamRegister key={`${id}:${view}`} detail={clientDetail} aiAvailable={aiProviderAvailable()} /> :
      "toolId" in clientDetail ? <OperationsWorkspace key={`${id}:${view}`} detail={clientDetail} filters={readDeskFilters(query)} /> :
      "selected" in clientDetail ? <DocumentReview key={`${clientDetail.selected?.id ?? "empty"}:${clientDetail.selected?.currentVersion ?? 0}`}
      domainId={id} detail={clientDetail} navigation={navigation} workOrigin={work?.origin} registryMode={view === "registry"}
      aiAvailable={aiProviderAvailable()} completionBack={focusedDocument ? completionBack : undefined} /> : focusedAction ?
      <TeamActionDetail key={focusedAction.id} domainId={id} detail={clientDetail}
        back={completionBack ?? { href: browseHref, label: "Back to Action tracker" }} /> :
      <ActionTracker key={id} domainId={id} detail={clientDetail} navigation={navigation} workOrigin={work?.origin} />}
  </Shell>;
}
