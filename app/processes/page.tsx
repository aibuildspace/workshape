import Link from "next/link";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { AppDomainSelect, AppDragHandle, DomainGroup } from "@/components/app-domains";
import { ProcessMap } from "@/components/process-map";
import { Shell } from "@/components/shell";
import { requestManagerId } from "@/lib/accounts";
import { appRegisterFilters, appRegisterFiltersFrom, appRegisterHref, appRegisterResourceHref } from "@/lib/app-register";
import { catalogSearch } from "@/lib/department-navigation";
import { processTitle } from "@/lib/process";
import { requireActor } from "@/lib/web-auth";
import { canManageDomain, canOrganizeDomain, listDomains, listEditableProcesses, listProcessLinks, listPublishedProcesses, processDomainAssignments } from "@/lib/workflow";

export default async function ProcessesPage({ searchParams }: PageProps<"/processes">) {
  const actor = await requireActor();
  const canSubmit = Boolean(requestManagerId(actor));
  const params = await searchParams;
  const { view, process: selectedProcess } = params;
  const filters = appRegisterFiltersFrom(params);
  const { query, filter } = filters;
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
    ...item, name: processTitle(item.name), canEdit: true,
  }));
  const matches = catalogSearch(query);
  const registerPublished = filter === "needs-publishing" ? published.map((item) => {
    const draft = editableById.get(item.id);
    return item.dirty && draft ? { ...item, name: processTitle(draft.name), purpose: draft.purpose } : item;
  }) : published;
  const rows = [...registerPublished, ...drafts].sort((first, second) => first.name.localeCompare(second.name))
    .filter((item) => matches(item.name, item.purpose, item.ownerName)
      && (filter !== "published" || item.version !== null)
      && (filter !== "needs-publishing" || item.version === null || item.dirty));
  const domains = listDomains();
  const organizedIds = new Set(domains.filter(({ id }) => canOrganizeDomain(actor, id)).map(({ id }) => id));
  const assignments = processDomainAssignments(rows.map((item) => item.id));
  const canMove = (item: typeof rows[number]) => item.canEdit || organizedIds.has(assignments.get(item.id) ?? "");
  const canDrag = rows.some(canMove);
  const filtered = Boolean(query) || filter !== "all";
  const noPublishedApps = filter === "published" && published.length === 0;
  const groups = [...domains.map((domain) => ({ ...domain, apps: rows.filter((item) => assignments.get(item.id) === domain.id) })),
    { id: "", name: "Unassigned", apps: rows.filter((item) => !assignments.get(item.id)) }];
  const visibleGroups = groups.filter((group) => group.apps.length || (!filtered &&
    (canDrag || (group.id && organizedIds.has(group.id)))));
  const publishedIds = new Set(published.map((item) => item.id));
  const selectedId = typeof selectedProcess === "string" && publishedIds.has(selectedProcess) ? selectedProcess : undefined;
  return <Shell actor={actor} section="processes">
    <header className="workspace-heading">
      <div><Link className="text-link" href="/modules">← Departments</Link><h1>App register</h1></div>
      <div className="workspace-toolbar">
        <nav className="workspace-views" aria-label="App views">
          <Link href={appRegisterHref(filters)} aria-current={!map ? "page" : undefined}>App list</Link>
          <Link href={appRegisterHref(filters, {})} aria-current={map ? "page" : undefined}>App map</Link>
        </nav>
        {actor.role === "function_owner" && <>
          <Link href={appRegisterResourceHref("/processes/new?start=import#import-process", filters)}
            className="button button-secondary">Import JSON</Link>
          <Link href={appRegisterResourceHref("/processes/new", filters)} className="button button-primary">New app</Link></>}
      </div>
    </header>
    <section className="panel workspace-surface" aria-label={map ? "Published app map" : "Apps"}>
      {map ? <ProcessMap key={selectedId ?? "map"} initialSelectedId={selectedId} canSubmit={canSubmit}
        aiAvailable={aiProviderAvailable()} registerFilters={filters}
        processes={published.map(({ id, name, purpose, ownerName, version, canEdit }) => ({ id, name, purpose, ownerName, version, canEdit }))}
        links={listProcessLinks().filter(({ sourceId, targetId }) => publishedIds.has(sourceId) && publishedIds.has(targetId))} /> : <div className="process-register">
          <div className="process-register-top">
            <form action="/processes" className="process-register-search" role="search" aria-label="App register">
              {filter !== "all" && <input type="hidden" name="status" value={filter} />}
              <label htmlFor="process-search">Search apps</label>
              <div><input key={query} id="process-search" type="search" name="q" defaultValue={query} maxLength={100}
                placeholder="Search by name, purpose, or owner" />
                <button className="button button-secondary" type="submit">Search</button>
                {query && <Link className="text-link" href={appRegisterHref({ ...filters, query: "" })}>Clear</Link>}</div>
            </form>
          </div>
          <div className="process-register-tools">
            <nav className="workspace-views" aria-label="Filter apps">
              {appRegisterFilters.filter(({ id }) => id !== "needs-publishing" || editable.length || actor.role === "function_owner" || id === filter)
                .map(({ id, label }) => <Link href={appRegisterHref({ query, filter: id })} key={id}
                  aria-current={filter === id ? "page" : undefined} scroll={false}>{label}</Link>)}
            </nav>
            <p role="status">{rows.length} {rows.length === 1 ? "app" : "apps"} {filtered ? "found" : "available"}</p>
          </div>
          {canDrag && <p className="app-domain-help">Drag an app into a department or use its Department menu.</p>}
          {visibleGroups.length ? <div className="app-domain-groups">{visibleGroups.map((group) => <DomainGroup id={group.id} name={group.name} count={group.apps.length}
            canManage={Boolean(group.id && canManageDomain(actor, group.id))} revealMatches={filtered}
            key={`${group.id}:${query}:${filter}`}>
            {group.apps.length ? <ul className="process-register-list">{group.apps.map((item) => <li key={item.id}>
            <article className="process-register-card">
              <div className="process-register-main">
                <div className="process-register-title">{canMove(item) && <AppDragHandle processId={item.id} name={item.name} />}<h3>{item.name}</h3>
                  <span className={`process-register-state${item.version === null || item.dirty ? " needs-attention" : ""}`}>
                    {item.version === null ? "Draft" : item.dirty ? "Draft changes" : `Published · v${item.version}`}</span></div>
                <p>{item.purpose || "Complete the draft details and intake form before publishing."}</p>
                <small>Owner: {item.ownerName}{item.version !== null && item.dirty ? ` · Published version ${item.version} is still available` : ""}</small>
                {canMove(item) && <AppDomainSelect processId={item.id} domainId={assignments.get(item.id) ?? null}
                  domains={domains.filter((domain) => item.canEdit || organizedIds.has(domain.id))} />}
              </div>
              <div className="process-register-actions">
                {item.version === null ? <Link className="button button-primary"
                  href={appRegisterResourceHref(`/processes/${item.id}/edit`, filters)}>Continue draft</Link> : <>
                  <Link className="button button-primary"
                    href={appRegisterResourceHref(`/processes/${item.id}/request`, filters)}>{canSubmit ? "Start request" : "View form"}</Link>
                  {item.canEdit && <Link className="button button-secondary"
                    href={appRegisterResourceHref(`/processes/${item.id}/edit`, filters)}>
                    {item.dirty ? "Review draft" : "Edit app"}</Link>}
                  <Link className="process-register-link" href={appRegisterHref(filters, { processId: item.id })}>View in map</Link>
                  <a className="process-register-link" href={`/processes/${item.id}/export`}>Export JSON</a>
                </>}
              </div>
            </article>
          </li>)}</ul> : <p className="app-domain-empty">{canDrag ? "Drag an app here, or assign one using its Department menu." : "No apps assigned."}</p>}
          </DomainGroup>)}</div> : <div className="process-register-empty">
            <h2>{noPublishedApps ? "No published apps" : filtered ? "No matching apps" : "No apps yet"}</h2>
            <p>{noPublishedApps ? "Request forms appear after an owner publishes an app." :
              filtered ? "Try another search or show all apps." : actor.role === "function_owner" ?
              "Create a draft to define the form and decision path." : "Published apps will appear here when they are ready."}</p>
            {filtered && (!noPublishedApps || drafts.length > 0) &&
              <Link className="button button-secondary" href="/processes">Show all apps</Link>}
          </div>}
        </div>}
    </section>
  </Shell>;
}
