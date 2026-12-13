import Link from "next/link";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { AppDomainSelect, AppDragHandle, DomainGroup } from "@/components/app-domains";
import { RequestFormCard } from "@/components/request-form-card";
import { ProcessMap } from "@/components/process-map";
import { Shell } from "@/components/shell";
import { requestManagerId } from "@/lib/accounts";
import { appRegisterFilters, appRegisterFiltersFrom, appRegisterHref, appRegisterResourceHref, type AppRegisterSelection } from "@/lib/app-register";
import { catalogSearch } from "@/lib/department-navigation";
import { processTitle } from "@/lib/process";
import { requireActor } from "@/lib/web-auth";
import { canManageDomain, canOrganizeDomain, latestOpenRequestsByProcess, listDomains, listEditableProcesses,
  listProcessLinks, listPublishedProcesses, processDomainAssignments } from "@/lib/workflow";

function FormSearch({ filters, manage = false }: { filters: AppRegisterSelection; manage?: boolean }) {
  const { query, filter } = filters;
  return <form action="/processes" className="process-register-search" role="search" aria-label="Find request forms">
    {manage && <input type="hidden" name="view" value="manage" />}
    {filter !== "all" && <input type="hidden" name="status" value={filter} />}
    <label htmlFor="process-search">Search forms</label>
    <div>
      <input key={query} id="process-search" type="search" name="q" defaultValue={query} maxLength={100}
        placeholder="Search by name or department" />
      <button className="button button-secondary" type="submit">Search</button>
      {query && <Link className="text-link" href={appRegisterHref({ ...filters, query: "" }, manage ? { view: "manage" } : undefined)}>Clear</Link>}
    </div>
  </form>;
}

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
  const domains = listDomains();
  const organizedIds = new Set(domains.filter(({ id }) => canOrganizeDomain(actor, id)).map(({ id }) => id));
  const canCreate = actor.role === "function_owner";
  const unfinishedDraft = editable.find((item) => item.version === null);
  const canManageForms = canCreate || editable.length > 0 || organizedIds.size > 0;
  const manage = !map && canManageForms && (view === "manage" || filter === "needs-publishing");
  const browseFilters = { query, filter: filter === "published" ? "published" : "all" } as const;
  const drafts = manage ? editable.filter((item) => item.version === null).map((item) => ({
    ...item, name: processTitle(item.name), canEdit: true,
  })) : [];
  const publishedRows = manage && filter === "needs-publishing" ? published.flatMap((item) => {
    const draft = editableById.get(item.id);
    return draft?.dirty ? [{ ...item, name: processTitle(draft.name), purpose: draft.purpose }] : [];
  }) : published;
  const candidates = [...publishedRows, ...drafts];
  const assignments = processDomainAssignments(candidates.map((item) => item.id));
  const matches = catalogSearch(query);
  const departmentNames = new Map(domains.map(({ id, name }) => [id, name]));
  const rows = candidates
    .filter((item) => (!manage || filter !== "published" || item.version !== null)
      && matches(item.name, item.purpose, departmentNames.get(assignments.get(item.id) ?? "") ?? "Unassigned", item.ownerName))
    .sort((first, second) => first.name.localeCompare(second.name));
  const canMove = (item: typeof rows[number]) => item.canEdit || organizedIds.has(assignments.get(item.id) ?? "");
  const canDrag = manage && rows.some(canMove);
  const filtered = Boolean(query) || (manage && filter !== "all");
  const groups = [...domains.map((domain) => ({ ...domain, apps: rows.filter((item) => assignments.get(item.id) === domain.id) })),
    { id: "", name: "Unassigned", apps: rows.filter((item) => !assignments.get(item.id)) }];
  const visibleGroups = groups.filter((group) => group.apps.length || (manage && !filtered &&
    (canDrag || organizedIds.has(group.id))));
  const publishedIds = new Set(published.map((item) => item.id));
  const selectedId = typeof selectedProcess === "string" && publishedIds.has(selectedProcess) ? selectedProcess : undefined;
  const openRequests = !map && !manage && rows.length > 0 ? latestOpenRequestsByProcess(actor) : undefined;
  return <Shell actor={actor} section="processes">
    <header className="workspace-heading catalog-heading">
      <div><Link className="text-link back-link" href="/modules">← Departments</Link><h1>Request forms</h1></div>
      {manage && canCreate && <Link href={appRegisterResourceHref("/processes/new", filters, "app-manage")}
        className="button button-primary">New request form</Link>}
      {!map && !manage && <Link className="button button-secondary" href="/work?view=mine">My requests</Link>}
    </header>
    <nav className="workspace-view-nav request-form-views" aria-label="Request form views">
      <Link href={appRegisterHref(browseFilters)} aria-current={!map && !manage ? "page" : undefined}>Browse forms</Link>
      {canManageForms && <Link href={appRegisterHref(manage || filter === "needs-publishing" ? filters : { query, filter: "all" }, { view: "manage" })}
        aria-current={manage ? "page" : undefined}>Manage forms</Link>}
      <Link href={appRegisterHref(filters, { view: "map" })} aria-current={map ? "page" : undefined}>Form map</Link>
    </nav>
    {map ? <section className="panel workspace-surface" aria-label="Published form map">
      <ProcessMap key={selectedId ?? "map"} initialSelectedId={selectedId} canSubmit={canSubmit}
        aiAvailable={aiProviderAvailable()} registerFilters={filters}
        processes={published.map(({ id, name, purpose, ownerName, version, canEdit }) => ({ id, name, purpose, ownerName, version, canEdit }))}
        links={listProcessLinks().filter(({ sourceId, targetId }) => publishedIds.has(sourceId) && publishedIds.has(targetId))} />
    </section> : manage ? <section className="panel workspace-surface process-register" aria-label="Manage request forms">
      <div className="process-register-top"><FormSearch filters={filters} manage /></div>
      <div className="process-register-tools">
        <nav className="workspace-views" aria-label="Filter forms">
          {appRegisterFilters.map(({ id, label }) => <Link href={appRegisterHref({ query, filter: id }, { view: "manage" })} key={id}
            aria-current={filter === id ? "page" : undefined} scroll={false}>{label}</Link>)}
        </nav>
        <p role="status">{rows.length} {rows.length === 1 ? "form" : "forms"}</p>
      </div>
      {canDrag && <p className="app-domain-help">To move a form, use its Department menu or drag it to a department.</p>}
      {visibleGroups.length ? <div className="app-domain-groups">{visibleGroups.map((group) => <DomainGroup id={group.id} name={group.name} count={group.apps.length}
        canManage={Boolean(group.id && canManageDomain(actor, group.id))} revealMatches={filtered}
        key={`${group.id}:${query}:${filter}`}>
        {group.apps.length ? <ul className="process-register-list">{group.apps.map((item) => <li key={item.id}>
          <article className="process-register-card">
            <div className="process-register-main">
              <div className="process-register-title">{canMove(item) && <AppDragHandle processId={item.id} name={item.name} />}<h3>{item.name}</h3>
                <span className={`process-register-state${item.version === null || item.dirty ? " needs-attention" : ""}`}>
                  {item.version === null ? "Draft" : item.dirty ? "Draft changes" : `Published · v${item.version}`}</span></div>
              {item.purpose && <p>{item.purpose}</p>}
              <small>Owner: {item.ownerName}{item.version !== null && item.dirty ? ` · Version ${item.version} is live` : ""}</small>
              {canMove(item) && <AppDomainSelect processId={item.id} domainId={assignments.get(item.id) ?? null}
                domains={domains.filter((domain) => item.canEdit || organizedIds.has(domain.id))} />}
            </div>
            <div className="process-register-actions">
              {item.canEdit && <Link className="button button-primary"
                href={appRegisterResourceHref(`/processes/${item.id}/edit`, filters, "app-manage")}>
                {item.version === null ? "Continue draft" : item.dirty ? "Review draft" : "Edit form"}</Link>}
              {item.version !== null && <>
                <Link className={item.canEdit ? "button button-secondary" : "button button-primary"}
                  href={appRegisterResourceHref(`/processes/${item.id}/request`, filters, "app-manage")}>View published form</Link>
                <Link className="process-register-link" href={appRegisterHref(filters, { view: "map", processId: item.id })}>View in map</Link>
              </>}
            </div>
          </article>
        </li>)}</ul> : <p className="app-domain-empty">No forms in this department.</p>}
      </DomainGroup>)}</div> : <div className="process-register-empty">
        <h2>{filter === "needs-publishing" && !query ? "No forms need publishing" : filtered ? "No matching forms" : "No request forms yet"}</h2>
        {filtered && <Link className="button button-secondary" href={appRegisterHref({ query: "", filter: "all" }, { view: "manage" })}>Show all forms</Link>}
      </div>}
    </section> : <section className="request-catalog" aria-label="Published request forms">
      {published.length > 0 && <div className="request-catalog-toolbar">
        <FormSearch filters={browseFilters} />
        {query && <p className="muted" role="status">{rows.length} {rows.length === 1 ? "form" : "forms"} found</p>}
      </div>}
      {visibleGroups.length > 0 ? visibleGroups.map((group) => <section key={group.id} className="request-catalog-group"
        aria-labelledby={`catalog-${group.id || "unassigned"}`}>
        <h2 id={`catalog-${group.id || "unassigned"}`}>{group.id ? group.name : "Other forms"}</h2>
        <ul className="request-form-grid">{group.apps.map((item) => {
          const open = openRequests?.get(item.id);
          return <RequestFormCard key={item.id} name={item.name} purpose={item.purpose} open={open}
            primary={{ href: appRegisterResourceHref(`/processes/${item.id}/request`, browseFilters),
              label: canSubmit ? open ? "Start another request" : "Start request" : "View form" }} />;
        })}</ul>
      </section>) : <div className="panel process-register-empty">
        <h2>{published.length ? "No matching forms" : "No published forms"}</h2>
        <p>{published.length ? "Try another name or department." : unfinishedDraft ? canCreate ?
          "Continue an existing draft, preview the form and review path, then publish when it’s ready." :
          "Continue your draft and preview the form and review path, then ask the HR function owner to publish it." : canCreate ?
          "Start with a template or a blank form, then preview and publish it for employees." :
          "The HR function owner publishes this catalog. Ask them about the form you need, or browse departments to find the team that maintains it."}</p>
        <div className="button-group">
          {published.length > 0 ? <Link className="button button-secondary" href="/processes">Show all forms</Link> : <>
            {unfinishedDraft && <Link className="button button-primary"
              href={appRegisterResourceHref(`/processes/${unfinishedDraft.id}/edit`, { query: "", filter: "all" }, "app-manage")}>
              Continue draft: {processTitle(unfinishedDraft.name)}</Link>}
            {canCreate && <Link className={`button ${unfinishedDraft ? "button-secondary" : "button-primary"}`}
              href={appRegisterResourceHref("/processes/new", filters, "app-manage")}>
              {editable.length ? "Create a form" : "Create your first form"}</Link>}
            {!canCreate && !unfinishedDraft && <Link className="button button-secondary" href="/modules">Browse departments</Link>}
          </>}
        </div>
      </div>}
    </section>}
  </Shell>;
}
