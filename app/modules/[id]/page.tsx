import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { AgentBuilderDialog } from "@/components/agent-builder";
import { DepartmentResourceRow } from "@/components/department-resource-row";
import { formatDate } from "@/components/case-display";
import { DepartmentSearchForm } from "@/components/department-search-form";
import { RequestFormCard } from "@/components/request-form-card";
import { Shell } from "@/components/shell";
import { requestManagerId } from "@/lib/accounts";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { agentTemplate } from "@/lib/agent-templates";
import { listAgents } from "@/lib/agents";
import { listDepartmentMaps } from "@/lib/department-process-maps";
import { catalogSearch, departmentBackHref, departmentDirectoryHref, departmentDirectoryScope, departmentQuery, departmentSettingsHref, departmentView,
  withDepartmentContext, type DepartmentSearch } from "@/lib/department-navigation";
import { financeObjectCatalog, financeToolCatalog } from "@/lib/finance";
import { moduleDetail } from "@/lib/module-setup";
import { processTitle } from "@/lib/process";
import { toolObjectCatalog } from "@/lib/resource-links";
import { teamToolCatalog } from "@/lib/team-tools";
import { requireActor } from "@/lib/web-auth";
import { latestOpenRequestsByProcess, WorkflowError } from "@/lib/workflow";

const sections = [
  { id: "apps", label: "Request forms" },
  { id: "processes", label: "Process maps" },
  { id: "library", label: "Tools" },
  { id: "agents", label: "Agents" },
] as const;

export default async function ModulePage({ params, searchParams }: PageProps<"/modules/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const { view, templates, settings, build, from, q, filter: requestedFilter,
    directoryQuery: directorySearch, directoryScope: directoryFilter } = await searchParams;
  let department;
  try { department = moduleDetail(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }

  const href = `/modules/${id}`;
  const views = sections.filter(({ id }) => id !== "processes" || department.canReadMap);
  const defaultSection = !department.apps.length && (department.tools.length || department.objects.length) ? "library" : "apps";
  const section = views.find(({ id }) => id === departmentView(view))?.id ?? defaultSection;
  const directoryQuery = departmentQuery(directorySearch);
  const directoryScope = departmentDirectoryScope(directoryFilter);
  const directory = { directoryQuery, directoryScope };
  const viewHref = departmentBackHref(id, section, { ...directory, departmentView: section });
  const query = departmentQuery(q);
  const filter = query ? views.find(({ id }) => id === departmentView(requestedFilter))?.id : undefined;
  const context = { departmentQuery: query, departmentView: section, departmentFilter: filter, ...directory };
  if (settings === "general" || settings === "rename" || settings === "members")
    redirect(departmentSettingsHref(id, settings === "members" ? "members" : "general", context, { rename: settings === "rename" }));
  if (templates === "open") redirect(departmentSettingsHref(id, section === "library" || from === "agent" ? "tools" : "forms",
    context, { fromAgent: from === "agent" }));
  const matches = catalogSearch(query);
  const canCreateApp = actor.role === "function_owner";
  const canSubmit = Boolean(requestManagerId(actor));
  const apps = department.apps.filter((app) => matches(processTitle(app.name), app.purpose));
  const maps = department.canReadMap && (query || section === "processes")
    ? listDepartmentMaps(actor, id).filter((map) => matches(map.name, map.purpose)) : [];
  const tools = department.tools.filter((tool) => matches(tool.name, tool.description));
  const objects = department.objects.filter((object) => matches(object.name, object.description));
  const agents = section === "agents" || query ? listAgents(actor)
    .filter((agent) => agent.domainId === id && matches(agent.name, agentTemplate(agent.templateId)?.description ?? "")) : [];
  const counts = { apps: apps.length, processes: maps.length, library: tools.length + objects.length, agents: agents.length };
  const showForms = query ? (!filter || filter === "apps") && counts.apps > 0 : section === "apps";
  const openRequests = showForms && apps.some((app) => app.version !== null) ? latestOpenRequestsByProcess(actor) : undefined;
  const total = counts.apps + counts.processes + counts.library + counts.agents;
  const resultCount = filter ? counts[filter] : total;
  const emptyLibrary = !query && section === "library" && !tools.length && !objects.length;
  const openBuilder = !query && section === "agents" && department.canManage && build === "open";

  return <Shell actor={actor} section="modules">
    <header className="workspace-heading catalog-heading department-heading">
      <div className="department-heading-title">
        <Link className="department-breadcrumb" href={departmentDirectoryHref(directoryQuery, directoryScope)}><span aria-hidden="true">←</span> Departments</Link>
        <h1>{department.name}</h1>
        {department.description && <p className="department-description muted">{department.description}</p>}
        <p className="department-owner muted">Owner <strong>{department.ownerName}</strong></p>
      </div>
      {department.canReadMap && <Link className="button button-secondary"
        href={departmentSettingsHref(id, department.canManage ? "general" : "members", context)}>
        {department.canManage ? "Settings" : "Members"}</Link>}
    </header>
    <div className="department-workspace">
      <div className="department-resources">
        {query ?
          <nav className="workspace-view-nav department-result-filters" aria-label="Filter search results">
            <Link href={departmentBackHref(id, section, { ...context, departmentFilter: undefined })} scroll={false}
              aria-current={!filter ? "page" : undefined}>All results <span>{total}</span></Link>
            {views.map((item) => <Link key={item.id}
              href={departmentBackHref(id, section, { ...context, departmentFilter: item.id })} scroll={false}
              aria-current={filter === item.id ? "page" : undefined}>{item.label} <span>{counts[item.id]}</span></Link>)}
          </nav> :
          <nav className="workspace-view-nav" aria-label="Department resources">
            {views.map((item) => <Link key={item.id} href={departmentBackHref(id, item.id, { ...directory, departmentView: item.id })}
              aria-current={section === item.id ? "page" : undefined}>{item.label}</Link>)}
          </nav>}
        <div className="department-toolbar">
          <DepartmentSearchForm action={href} label="Search this department"
            placeholder="Search this department" query={query} clearHref={viewHref} compact
            filters={{ view: section, filter, ...directory }} />
          {!query && <div className="button-group department-resource-actions">
            {section === "apps" && <Link className="button button-secondary" href="/work?view=mine">My requests</Link>}
            {section === "apps" && canCreateApp && <Link className="button button-primary"
              href={withDepartmentContext(`/processes/new?module=${id}`, context)}>New request form</Link>}
            {section === "apps" && department.canManage && <Link className="button button-secondary"
              href={departmentSettingsHref(id, "forms", context)}>Form templates</Link>}
            {section === "library" && department.canManage && !emptyLibrary && <Link className="button button-secondary"
              href={departmentSettingsHref(id, "tools", context)}>Manage tools</Link>}
            {section === "processes" && department.canReadMap && <>
              <Link className="button button-secondary" href="/process-landscape">Process landscape</Link>
              <Link className="button button-primary"
                href={withDepartmentContext(`/modules/${id}/maps/new`, context)}>New process map</Link>
            </>}
            {section === "agents" && department.canManage && <AgentBuilderDialog key={id}
              department={{ id, name: department.name }} resources={toolObjectCatalog(actor, id)} initiallyOpen={openBuilder}
              aiAvailable={aiProviderAvailable()} />}
          </div>}
        </div>
        {query && <p className={`muted ${resultCount ? "catalog-result-count" : "department-empty"}`} role="status">
          {resultCount ? `${resultCount} ${resultCount === 1 ? "resource" : "resources"} found` :
            total ? "No matches in this category. Choose another category." : "No matching resources. Try another search."}
        </p>}
        <div className="department-resource-groups">
          {(query ? (!filter || filter === "processes") && counts.processes > 0 : section === "processes" && department.canReadMap) &&
            <section aria-labelledby="department-processes-title">
              <h2 id="department-processes-title" className={query ? "department-group-title" : "sr-only"}>Process maps</h2>
              {maps.length ? <div className="department-process-table" role="region" aria-label="Department processes" tabIndex={0}>
                <table><thead><tr><th scope="col">Process</th><th scope="col">Last edited</th><th scope="col">Status</th></tr></thead>
                  <tbody>{maps.map((map) => <tr key={map.id}><td><Link href={withDepartmentContext(`/modules/${id}/maps/${map.id}`, context)}>{map.name}</Link>
                    {map.purpose && <small>{map.purpose}</small>}</td>
                    <td><time dateTime={map.updatedAt}>{formatDate(map.updatedAt)}</time></td>
                    <td><span className="department-process-status" data-approved={Boolean(map.approvedVersion)}>
                      {map.approvedVersion ? `Approved v${map.approvedVersion}` : "Draft"}</span>
                      {map.hasDraftChanges && map.approvedVersion && <small>Draft changes</small>}</td></tr>)}</tbody></table></div>
                : <p className="department-empty muted">No processes yet. Create a map of the steps and handoffs your department manages.</p>}
            </section>}
          {showForms && <section aria-labelledby="department-apps-title">
            <h2 id="department-apps-title" className={query ? "department-group-title" : "sr-only"}>Request forms</h2>
            {apps.length ? <ul className="request-form-grid">{apps.map((app) => {
              const editHref = withDepartmentContext(`/processes/${app.id}/edit`, context);
              const name = processTitle(app.name);
              if (app.version === null) return <RequestFormCard key={app.id} name={name} purpose={app.purpose} note="Draft"
                primary={app.canEdit ? { href: editHref, label: "Continue draft" } : undefined} />;
              const open = openRequests?.get(app.id);
              return <RequestFormCard key={app.id} name={name} purpose={app.purpose} open={open}
                primary={{ href: withDepartmentContext(`/processes/${app.id}/request`, context),
                  label: canSubmit ? open ? "Start another request" : "Start request" : "View form" }}
                note={app.canEdit ? `Published · v${app.version}${app.dirty ? " · Draft changes" : ""}` : undefined}
                edit={app.canEdit ? { label: app.dirty ? "Review draft" : "Edit form", href: editHref } : undefined} />;
            })}</ul> : <div className="department-empty">
              <h3>No request forms yet</h3>
              <p className="muted">{canCreateApp ? "Create a form people can submit for review." :
                "Published forms will appear here when they’re ready."}</p>
            </div>}
          </section>}
          {emptyLibrary ? <section className="department-empty" aria-labelledby="department-library-title">
            <h2 id="department-library-title" className="sr-only">Tools</h2>
            <p className="muted">{department.canManage ? "Use a template to add tools and their linked objects." :
              "Tools and shared objects available to you will appear here."}</p>
            {department.canManage && <Link className="button button-primary" href={departmentSettingsHref(id, "tools", context)}>Add tools</Link>}
          </section> : (query ? (!filter || filter === "library") && counts.library > 0 : section === "library") &&
            <DepartmentLibrary id={id} department={department} actor={actor} tools={tools} objects={objects}
              context={context} />}
          {(query ? (!filter || filter === "agents") && counts.agents > 0 : section === "agents") &&
            <section aria-labelledby="department-agents-title">
              <h2 id="department-agents-title" className={query ? "department-group-title" : "sr-only"}>Agents</h2>
              {agents.length ? <ul className="module-resource-list department-resource-list">{agents.map((agent) =>
                <DepartmentResourceRow key={agent.id} name={agent.name} href={withDepartmentContext(`/agents/${agent.id}`, context)}
                  description={agentTemplate(agent.templateId)?.description}
                  status={{ label: agent.status === "active" ? "Active" : "Draft", tone: agent.status === "active" ? "ready" : "draft",
                    note: [department.canManage && agent.pendingCount > 0 && `${agent.pendingCount} awaiting review`,
                      agent.returnedCount > 0 && `${agent.returnedCount} returned for changes`].filter(Boolean).join(" · ") }} />)}</ul> : <p className="department-empty muted">{department.canManage ?
                  "No agents yet. Create a draft from a supported skill." : "Ask a department admin if you need access to an agent."}</p>}
            </section>}
        </div>
      </div>
    </div>
  </Shell>;
}

function DepartmentLibrary({ id, department, actor, tools, objects, context }: {
  id: string; department: ReturnType<typeof moduleDetail>; actor: Awaited<ReturnType<typeof requireActor>>;
  tools: typeof department.tools; objects: typeof department.objects; context: DepartmentSearch;
}) {
  const financeTools = financeToolCatalog(actor).filter((item) => item.domain.id === id);
  const financeObjects = financeObjectCatalog(actor).filter((item) => item.domain.id === id);
  const teamTools = teamToolCatalog(actor).filter((item) => item.domainId === id);
  const teamView = (toolId: string) => toolId === "action-tracker" ? "actions" : toolId === "document-registry" ? "registry" : "documents";

  return <>
    {tools.length > 0 && <section aria-labelledby="department-tools-title">
      <h2 id="department-tools-title" className="department-group-title">Tools</h2>
      <ul className="module-resource-list department-resource-list">{tools.map((tool) => {
        const finance = financeTools.find((item) => item.id === tool.id);
        const team = teamTools.find((item) => item.id === tool.id);
        const href = tool.id === "organisation-chart" ? `/tools/organisation-chart?module=${id}` :
          tool.id === "recruitment" ? `/recruitment/${id}` : tool.id === "employee-lifecycle" ? `/hr/${id}` : tool.id === "payroll-handoff" ? `/payroll/${id}` :
          finance ? `/finance/${id}?view=${finance.view}` : team ? `/team/${id}?view=${teamView(team.id)}` : undefined;
        return <DepartmentResourceRow key={tool.id} name={tool.name} description={tool.description}
          href={href && withDepartmentContext(href, context)} />;
      })}</ul>
    </section>}
    {objects.length > 0 && <section aria-labelledby="department-objects-title">
      <h2 id="department-objects-title" className="department-group-title">Objects</h2>
      <ul className="module-resource-list department-resource-list">{objects.map((object) => {
        const finance = financeObjects.find((item) => item.id === object.id);
        const team = teamTools.find((item) => item.objectId === object.id && item.id === "document-registry") ??
          teamTools.find((item) => item.objectId === object.id);
        const href = object.id === "recruitment-candidates" ? `/recruitment/${id}` : object.id === "employees" ? `/objects/employees?module=${id}` : object.id === "payroll-batches" ? `/payroll/${id}` :
          finance ? `/finance/${id}?view=${finance.view}` : team ? `/team/${id}?view=${teamView(team.id)}` : undefined;
        const agentAnchor = object.id === "contracts" ? "agent-upload" : object.id === "obligations" ? "agent-output" : null;
        const sources = agentAnchor ? department.agents.map((agent) => ({
          ...agent, href: withDepartmentContext(`/agents/${agent.id}#${agentAnchor}`, context),
        })) : [];
        return <DepartmentResourceRow key={object.id} name={object.name} description={object.description}
          href={href ? withDepartmentContext(href, context) : sources.length === 1 ? sources[0].href : undefined}>
          {sources.length === 1 && <p className="department-resource-description">Opens {object.id === "contracts" ? "source contracts" : "saved obligations"} in {sources[0].name}.</p>}
          {sources.length > 1 && <details className="department-object-sources">
            <summary>Choose an agent<span className="sr-only"> for {object.name}</span></summary>
            <ul>{sources.map((agent) => <li key={agent.id}><Link className="text-link" href={agent.href}>{agent.name}</Link></li>)}</ul>
          </details>}
        </DepartmentResourceRow>;
      })}</ul>
    </section>}
  </>;
}
