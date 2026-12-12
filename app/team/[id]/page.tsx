import Link from "next/link";
import { departmentBackHref, departmentBackLabel, departmentContext, withDepartmentContext } from "@/lib/department-navigation";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { ActionTracker, DocumentReview } from "@/components/team-workspace";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { moduleDetail } from "@/lib/module-setup";
import { actionWorkspace, documentWorkspace } from "@/lib/team-tools";
import { readDocumentList } from "@/lib/team-views";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export default async function TeamPage({ params, searchParams }: PageProps<"/team/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const query = await searchParams;
  let module;
  try { module = moduleDetail(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const hasActions = module.tools.some((item) => item.id === "action-tracker");
  const hasDocuments = module.tools.some((item) => item.id === "document-review");
  const hasRegistry = module.tools.some((item) => item.id === "document-registry");
  const view = query.view === "registry" ? "registry" : query.view === "documents" ? "documents" :
    query.view === "actions" ? "actions" : hasRegistry ? "registry" : hasActions ? "actions" : "documents";
  if (view === "actions" && !hasActions || view === "documents" && !hasDocuments ||
    view === "registry" && !hasRegistry) notFound();
  let detail;
  try { detail = view === "actions" ? actionWorkspace(actor, id) :
    documentWorkspace(actor, id, typeof query.document === "string" ? query.document : undefined,
      readDocumentList(query.q, query.status, view === "registry")); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const clientDetail = JSON.parse(JSON.stringify(detail)) as typeof detail;
  const context = departmentContext(query);
  const actionId = typeof query.action === "string" && !("selected" in detail) &&
    detail.actions.some(({ id }) => id === query.action) ? query.action : undefined;
  const linkTo = (tab: "actions" | "documents" | "registry") => {
    const params = new URLSearchParams({ view: tab });
    if (tab !== "actions" && "selected" in detail) {
      if (detail.selected) params.set("document", detail.selected.id);
      const list = readDocumentList(detail.listOptions?.query, detail.listOptions?.filter, tab === "registry");
      if (list.query) params.set("q", list.query);
      if (list.filter) params.set("status", list.filter);
    } else if (tab === "actions" && actionId) {
      params.set("action", actionId);
    }
    return withDepartmentContext(`/team/${id}?${params}`, context);
  };
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading"><div><Link className="text-link" href={departmentBackHref(id, "library", query)}>← {departmentBackLabel(query, `${module.name} library`)}</Link>
      <h1>{view === "actions" ? "Action tracker" : view === "registry" ? "Document registry" : "Document review"}</h1>
      <p>{view === "actions" ? "Assign work and keep its completion history." : view === "registry" ?
        "Find documents, track ownership and review dates, and keep every version together." :
        "Compare document versions, comment, and record a review decision."}</p></div></header>
    {[hasActions, hasDocuments, hasRegistry].filter(Boolean).length > 1 && <nav className="library-nav" aria-label="Department tools">
      {hasActions && <Link aria-current={view === "actions" ? "page" : undefined} href={linkTo("actions")}>Actions</Link>}
      {hasDocuments && <Link aria-current={view === "documents" ? "page" : undefined} href={linkTo("documents")}>Review</Link>}
      {hasRegistry && <Link aria-current={view === "registry" ? "page" : undefined} href={linkTo("registry")}>Registry</Link>}
    </nav>}
    {"selected" in clientDetail ? <DocumentReview key={`${clientDetail.selected?.id ?? "empty"}:${clientDetail.selected?.currentVersion ?? 0}`}
      domainId={id} detail={clientDetail} departmentContext={context} registryMode={view === "registry"}
      aiAvailable={aiProviderAvailable()} /> : <ActionTracker key={`${id}:${actionId ?? ""}`}
        domainId={id} detail={clientDetail} actionId={actionId} departmentContext={context} />}
  </Shell>;
}
