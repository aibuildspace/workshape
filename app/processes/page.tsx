import Link from "next/link";
import { AppDomainSelect, AppDragHandle, DomainGroup } from "@/components/app-domains";
import { ProcessMap } from "@/components/process-map";
import { Shell } from "@/components/shell";
import { requestManagerId } from "@/lib/accounts";
import { processTitle } from "@/lib/process";
import { requireActor } from "@/lib/web-auth";
import { canManageDomain, canOrganizeDomain, listDomains, listEditableProcesses, listProcessLinks, listPublishedProcesses, processDomainAssignments } from "@/lib/workflow";

export default async function ProcessesPage({ searchParams }: PageProps<"/processes">) {
  const actor = await requireActor();
  const canSubmit = Boolean(requestManagerId(actor));
  const { view, process: selectedProcess, q } = await searchParams;
  const map = view === "map";
  const editable = listEditableProcesses(actor);
  const editableById = new Map(editable.map((item) => [item.id, item]));
  const published = listPublishedProcesses()
    .map((item) => ({
      id: item.id, name: processTitle(item.definition.name), ownerName: item.ownerName,
      purpose: item.definition.purpose, version: item.version, canEdit: editableById.has(item.id),
      dirty: editableById.get(item.id)?.dirty ?? false,
    }))
    .sort((first, second) => first.name.localeCompare(second.name));
  const drafts = editable.filter((item) => item.version === null).map((item) => ({
    ...item, name: processTitle(item.name), purpose: "", canEdit: true,
  }));
  const query = typeof q === "string" ? q.trim().slice(0, 100) : "";
  const rows = [...published, ...drafts].sort((first, second) => first.name.localeCompare(second.name))
    .filter((item) => !query || [item.name, item.purpose, item.ownerName]
      .some((value) => value.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  const domains = listDomains();
  const assignments = processDomainAssignments(rows.map((item) => item.id));
  const groups = [...domains.map((domain) => ({ ...domain, apps: rows.filter((item) => assignments.get(item.id) === domain.id) })),
    { id: "", name: "Unassigned", apps: rows.filter((item) => !assignments.get(item.id)) }];
  const publishedIds = new Set(published.map((item) => item.id));
  const selectedId = typeof selectedProcess === "string" && publishedIds.has(selectedProcess) ? selectedProcess : undefined;
  return <Shell actor={actor} section="processes">
    <header className="workspace-heading">
      <div><Link className="text-link" href="/modules">← Departments</Link><h1>App register</h1></div>
      <div className="workspace-toolbar">
        <nav className="workspace-views" aria-label="App views">
          <Link href="/processes" aria-current={!map ? "page" : undefined}>All apps</Link>
          <Link href="/processes?view=map" aria-current={map ? "page" : undefined}>App map</Link>
        </nav>
        {actor.role === "function_owner" && <><Link href="/processes/new?start=import#import-process" className="button button-secondary">Import JSON</Link>
          <Link href="/processes/new" className="button button-primary">New app</Link></>}
      </div>
    </header>
    <p className="processes-intro">Find an app, continue a draft, or explore how published apps connect.</p>
    <section className="panel workspace-surface" aria-label={map ? "Published app map" : "Apps"}>
      {map ? <ProcessMap key={selectedId ?? "map"} initialSelectedId={selectedId} canSubmit={canSubmit} aiAvailable={Boolean(process.env.OPENAI_API_KEY)}
        processes={published.map(({ id, name, purpose, ownerName, version, canEdit }) => ({ id, name, purpose, ownerName, version, canEdit }))}
        links={listProcessLinks().filter(({ sourceId, targetId }) => publishedIds.has(sourceId) && publishedIds.has(targetId))} /> : <div className="process-register">
          <div className="process-register-top">
            <form action="/processes" className="process-register-search">
              <label htmlFor="process-search">Search apps</label>
              <div><input id="process-search" type="search" name="q" defaultValue={query} maxLength={100}
                placeholder="Search by name, purpose, or owner" />
                <button className="button button-secondary" type="submit">Search</button>
                {query && <Link className="text-link" href="/processes">Clear</Link>}</div>
            </form>
            <div className="process-register-tools"><p role="status">{rows.length} {rows.length === 1 ? "app" : "apps"}{query ? " found" : " available"}</p></div>
          </div>
          {(rows.length > 0 || (!query && domains.length > 0)) && <p className="app-domain-help">Drag an app by its handle onto a department, or use its Department menu.</p>}
          {rows.length || (!query && domains.length) ? <div className="app-domain-groups">{groups.filter((group) => !query || group.apps.length).map((group) => <DomainGroup id={group.id} name={group.name} count={group.apps.length} canManage={Boolean(group.id && canManageDomain(actor, group.id))} key={group.id || "unassigned"}>
            {group.apps.length ? <ul className="process-register-list">{group.apps.map((item) => <li key={item.id}>
            <article className="process-register-card">
              <div className="process-register-main">
                <div className="process-register-title">{(item.canEdit || Boolean(group.id && canOrganizeDomain(actor, group.id))) && <AppDragHandle processId={item.id} name={item.name} />}<h3>{item.name}</h3>
                  <span className={`process-register-state${item.version === null || item.dirty ? " needs-attention" : ""}`}>
                    {item.version === null ? "Draft" : item.dirty ? "Draft changes" : `Published · v${item.version}`}</span></div>
                <p>{item.purpose || "Complete the draft details and intake form before publishing."}</p>
                <small>Owner: {item.ownerName}{item.version !== null && item.dirty ? ` · Published version ${item.version} is still available` : ""}</small>
                {(item.canEdit || Boolean(group.id && canOrganizeDomain(actor, group.id))) && <AppDomainSelect processId={item.id} domainId={assignments.get(item.id) ?? null} domains={domains.filter((domain) => item.canEdit || canOrganizeDomain(actor, domain.id))} />}
              </div>
              <div className="process-register-actions">
                {item.version === null ? <Link className="button button-primary" href={`/processes/${item.id}/edit`}>Continue draft</Link> : <>
                  <Link className="button button-primary" href={`/processes/${item.id}/request`}>{canSubmit ? "Start request" : "View form"}</Link>
                  {item.canEdit && <Link className="button button-secondary" href={`/processes/${item.id}/edit`}>
                    {item.dirty ? "Review draft" : "Edit app"}</Link>}
                  <Link className="process-register-link" href={`/processes?view=map&process=${item.id}`}>View in map</Link>
                  <a className="process-register-link" href={`/processes/${item.id}/export`}>Export JSON</a>
                </>}
              </div>
            </article>
          </li>)}</ul> : <p className="app-domain-empty">Drag an app here, or assign one using its Department menu.</p>}
          </DomainGroup>)}</div> : <div className="process-register-empty"><h2>{query ? "No matching apps" : "No apps yet"}</h2>
            <p>{query ? "Try another name, purpose, or owner." : actor.role === "function_owner" ?
              "Create a draft to define the form and decision path." : "Published apps will appear here when they are ready."}</p>
            {query ? <Link className="button button-secondary" href="/processes">Clear search</Link> : actor.role === "function_owner" &&
              <Link className="button button-primary" href="/processes/new">Create an app</Link>}
          </div>}
        </div>}
    </section>
  </Shell>;
}
