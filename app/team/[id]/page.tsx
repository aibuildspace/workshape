import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { ActionTracker, DocumentReview, TeamActionDetail } from "@/components/team-workspace";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { moduleDetail } from "@/lib/module-setup";
import { actionWorkspace, documentWorkspace } from "@/lib/team-tools";
import { readDocumentList } from "@/lib/team-views";
import { toolBack, toolContext, withToolContext } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { withWorkOrigin } from "@/lib/work-navigation";
import { workReturn } from "@/lib/work-queue";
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
  if (view === "actions" && query.action !== undefined && typeof query.action !== "string") notFound();
  const actionId = view === "actions" && typeof query.action === "string" ? query.action : undefined;
  const documentId = typeof query.document === "string" ? query.document : undefined;
  const work = workReturn(query);
  let detail;
  try { detail = view === "actions" ? actionWorkspace(actor, id, actionId) :
    documentWorkspace(actor, id, documentId,
      readDocumentList(query.q, query.status, view === "registry")); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const focusedDocument = work && documentId && "selected" in detail ? detail.selected : null;
  const clientDetail = JSON.parse(JSON.stringify(focusedDocument ? { ...detail, documents: [] } : detail)) as typeof detail;
  const navigation = toolContext(query);
  const source = toolBack(query, module);
  const back = work ?? source;
  const focusedAction = actionId !== undefined && !("selected" in clientDetail) ? clientDetail.actions[0] : undefined;
  const toolName = view === "actions" ? "Action tracker" : view === "registry" ? "Document registry" : "Document review";
  const focusedTitle = focusedAction?.title ?? focusedDocument?.title;
  const completionBack = work ? { href: work.href, label: `Back to ${work.label === "Work queue" ? "work queue" : work.label}` } : undefined;
  const browseHref = withWorkOrigin(withToolContext(`/team/${id}?${new URLSearchParams({ view })}`, navigation), work?.origin);
  const linkTo = (tab: "actions" | "documents" | "registry") => {
    const params = new URLSearchParams({ view: tab });
    if (tab !== "actions" && "selected" in detail) {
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
      <p>{focusedTitle ? `${toolName} · ${module.name}` : view === "actions" ?
        "Assign work and keep its completion history." : view === "registry" ?
        "Find documents, track ownership and review dates, and keep every version together." :
        "Compare document versions, comment, and record a review decision."}</p></div>
      {(focusedAction || focusedDocument) && <Link className="button button-secondary" href={browseHref}>
        {focusedAction ? "All actions" : "All documents"}</Link>}
    </header>
    {!focusedAction && !focusedDocument && [hasActions, hasDocuments, hasRegistry].filter(Boolean).length > 1 && <nav className="library-nav" aria-label="Department tools">
      {hasActions && <Link aria-current={view === "actions" ? "page" : undefined} href={linkTo("actions")}>Actions</Link>}
      {hasDocuments && <Link aria-current={view === "documents" ? "page" : undefined} href={linkTo("documents")}>Review</Link>}
      {hasRegistry && <Link aria-current={view === "registry" ? "page" : undefined} href={linkTo("registry")}>Registry</Link>}
    </nav>}
    {"selected" in clientDetail ? <DocumentReview key={`${clientDetail.selected?.id ?? "empty"}:${clientDetail.selected?.currentVersion ?? 0}`}
      domainId={id} detail={clientDetail} navigation={navigation} workOrigin={work?.origin} registryMode={view === "registry"}
      aiAvailable={aiProviderAvailable()} completionBack={focusedDocument ? completionBack : undefined} /> : focusedAction ?
      <TeamActionDetail key={focusedAction.id} domainId={id} detail={clientDetail}
        back={completionBack ?? { href: browseHref, label: "Back to Action tracker" }} /> :
      <ActionTracker key={id} domainId={id} detail={clientDetail} navigation={navigation} workOrigin={work?.origin} />}
  </Shell>;
}
