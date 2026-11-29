import Link from "next/link";
import { departmentBackHref, departmentBackLabel, departmentContext, withDepartmentContext } from "@/lib/department-navigation";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { ActionTracker, DocumentReview } from "@/components/team-workspace";
import { moduleDetail } from "@/lib/module-setup";
import { actionWorkspace, documentWorkspace } from "@/lib/team-tools";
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
    documentWorkspace(actor, id, typeof query.document === "string" ? query.document : undefined); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const clientDetail = JSON.parse(JSON.stringify(detail)) as typeof detail;
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading"><div><Link className="text-link" href={departmentBackHref(id, "library", query)}>← {departmentBackLabel(query, `${module.name} library`)}</Link>
      <h1>{view === "actions" ? "Action tracker" : view === "registry" ? "Document registry" : "Document review"}</h1>
      <p>{view === "actions" ? "Assign work and keep its completion history." : view === "registry" ?
        "Find documents, track ownership and review dates, and keep every version together." :
        "Compare document versions, comment, and record a review decision."}</p></div></header>
    {[hasActions, hasDocuments, hasRegistry].filter(Boolean).length > 1 && <nav className="library-nav" aria-label="Department tools">
      {hasActions && <Link aria-current={view === "actions" ? "page" : undefined} href={withDepartmentContext(`/team/${id}?view=actions`, query)}>Actions</Link>}
      {hasDocuments && <Link aria-current={view === "documents" ? "page" : undefined} href={withDepartmentContext(`/team/${id}?view=documents`, query)}>Review</Link>}
      {hasRegistry && <Link aria-current={view === "registry" ? "page" : undefined} href={withDepartmentContext(`/team/${id}?view=registry`, query)}>Registry</Link>}
    </nav>}
    {view === "actions" ? <ActionTracker domainId={id} detail={clientDetail as ReturnType<typeof actionWorkspace>} /> :
      <DocumentReview key={`${(clientDetail as ReturnType<typeof documentWorkspace>).selected?.id || "empty"}:${
        (clientDetail as ReturnType<typeof documentWorkspace>).selected?.currentVersion || 0}:${
        (clientDetail as ReturnType<typeof documentWorkspace>).selected?.metadataRevision || 0}`}
        domainId={id} detail={clientDetail as ReturnType<typeof documentWorkspace>}
        departmentContext={departmentContext(query)}
        registryMode={view === "registry"} aiAvailable={Boolean(process.env.OPENAI_API_KEY)} />}
  </Shell>;
}
