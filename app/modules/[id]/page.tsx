import Link from "next/link";
import { notFound } from "next/navigation";
import { AgentBuilderDialog } from "@/components/agent-builder";
import { DepartmentResourceRow } from "@/components/department-resource-row";
import { formatDate } from "@/components/case-display";
import { DepartmentSearchForm } from "@/components/department-search-form";
import { DepartmentSettingsDialog } from "@/components/department-settings-dialog";
import { Shell } from "@/components/shell";
import { TemplateDialog } from "@/components/template-dialog";
import { displayAccountEmail } from "@/lib/account-display";
import { requestManagerId } from "@/lib/accounts";
import { aiProviderAvailable } from "@/lib/ai-provider";
import { agentTemplate } from "@/lib/agent-templates";
import { listAgents } from "@/lib/agents";
import { listDepartmentMaps } from "@/lib/department-process-maps";
import { catalogSearch, departmentBackHref, departmentDirectoryHref, departmentQuery, departmentView,
  withDepartmentContext, type DepartmentSearch } from "@/lib/department-navigation";
import { financeObjectCatalog, financeToolCatalog } from "@/lib/finance";
import { moduleDetail } from "@/lib/module-setup";
import { processTitle } from "@/lib/process";
import { toolObjectCatalog } from "@/lib/resource-links";
import { teamToolCatalog } from "@/lib/team-tools";
import { requireActor } from "@/lib/web-auth";
import { appTemplateInstallations, domainSettings, WorkflowError } from "@/lib/workflow";

const sections = [
  { id: "apps", label: "Apps" },
  { id: "processes", label: "Process maps" },
  { id: "library", label: "Library" },
  { id: "agents", label: "Agents" },
] as const;

export default async function ModulePage({ params, searchParams }: PageProps<"/modules/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const { view, templates, settings, build, from, q, filter: requestedFilter, directoryQuery: directorySearch } = await searchParams;
  const settingsSection = settings === "members" ? "members" : "general";
  const renameRequested = settings === "rename";
  const openSettings = settings === "general" || settings === "members" || renameRequested;
  let department;
  let settingsData;
  try {
    department = moduleDetail(actor, id);
    settingsData = department.canManage || settings === "members" ? domainSettings(actor, id) : null;
  } catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }

  const href = `/modules/${id}`;
  const views = sections.filter(({ id }) => id !== "processes" || department.canReadMap);
  const section = views.find(({ id }) => id === departmentView(view))?.id ?? "apps";
  const directoryQuery = departmentQuery(directorySearch);
  const viewHref = departmentBackHref(id, section, { directoryQuery });
  const query = departmentQuery(q);
  const filter = query ? views.find(({ id }) => id === departmentView(requestedFilter))?.id : undefined;
  const context = { departmentQuery: query, departmentView: section, departmentFilter: filter, directoryQuery };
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
  const total = counts.apps + counts.processes + counts.library + counts.agents;
  const resultCount = filter ? counts[filter] : total;
  const templateCategory = filter === "processes" || section === "processes" ? "apps" : filter ?? section;

  const emptyLibrary = !query && section === "library" && !tools.length && !objects.length;
  const openBuilder = !query && section === "agents" && department.canManage && !openSettings && build === "open";
  const templatesDialog = department.canManage && <TemplateDialog key={`${id}:${templateCategory}`}
    department={{ id, name: department.name }} departments={[]}
    installations={appTemplateInstallations(actor).filter((item) => item.domainId === id)}
    canInstall={canCreateApp} aiAvailable={aiProviderAvailable()}
    initialCategory={templateCategory} initiallyOpen={!openSettings && !openBuilder && templates === "open"}
    triggerLabel={emptyLibrary ? "Browse templates" : undefined} returnToAgent={from === "agent"} />;

  return <Shell actor={actor} section="modules">
    <header className="workspace-heading department-heading">
      <div className="department-heading-title">
        <Link className="department-breadcrumb" href={departmentDirectoryHref(directoryQuery)}><span aria-hidden="true">←</span> Departments</Link>
        <h1>{department.name}</h1>
      </div>
      {settingsData && <div className="button-group department-heading-actions">
        {department.canManage && <Link className="button button-secondary" href={`/admin/permissions?view=resources&department=${id}`}>
          Review access
        </Link>}
        <DepartmentSettingsDialog key={`${id}:${settingsSection}:${renameRequested}`} actorId={actor.id} renameRequested={renameRequested} department={{ ...settingsData,
            members: settingsData.members.map((member) => ({ ...member, email: displayAccountEmail(member.email) })),
          }}
          library={department.canManage ? {
            hasTool: department.tools.some((item) => item.id === "organisation-chart"),
            hasObject: department.objects.some((item) => item.id === "employees"),
            hasFinance: department.tools.some((item) => item.id === "finance-actuals"),
            attachments: toolObjectCatalog(actor, id),
          } : null}
          initialSection={settingsSection} initiallyOpen={openSettings} />
        {!emptyLibrary && templatesDialog}
      </div>}
    </header>
    <div className={`department-workspace${section === "processes" && !query ? " is-processes" : ""}`}>
      <div className="department-resources">
        <DepartmentSearchForm action={href} label="Search this department"
          placeholder="Search this department" query={query} clearHref={viewHref} compact
          filters={{ view: section === "apps" ? undefined : section, filter, directoryQuery }} />
        {query ? <>
          <nav className="department-view-nav department-result-filters" aria-label="Filter search results">
            <Link href={departmentBackHref(id, section, { ...context, departmentFilter: undefined })} scroll={false}
              aria-current={!filter ? "page" : undefined}>All <span>{total}</span></Link>
            {views.map((item) => <Link key={item.id}
              href={departmentBackHref(id, section, { ...context, departmentFilter: item.id })} scroll={false}
              aria-current={filter === item.id ? "page" : undefined}>{item.label} <span>{counts[item.id]}</span></Link>)}
          </nav>
          <div className="department-search-summary">
            <h2>Search results</h2>
            <p className="muted" role="status">{resultCount ? `${resultCount} ${resultCount === 1 ? "resource" : "resources"} found` :
              total ? "No matches in this category. Choose another category." : "No matching resources. Try another search."}</p>
          </div>
        </> : <div className="department-toolbar">
          <nav className="department-view-nav" aria-label="Department resources">
            {views.map((item) => <Link key={item.id} href={departmentBackHref(id, item.id, { directoryQuery })}
              aria-current={section === item.id ? "page" : undefined}>{item.label}</Link>)}
          </nav>
          {section === "apps" && canCreateApp && <Link className="button button-primary"
            href={withDepartmentContext(`/processes/new?module=${id}`, context)}>New app</Link>}
          {section === "processes" && department.canReadMap && <Link className="button button-primary"
            href={withDepartmentContext(`/modules/${id}/maps/new`, context)}>New process map</Link>}
          {section === "agents" && department.canManage && <AgentBuilderDialog key={id}
            department={{ id, name: department.name }} resources={toolObjectCatalog(actor, id)} initiallyOpen={openBuilder}
            aiAvailable={aiProviderAvailable()} />}
        </div>}
        <div className="department-resource-groups">
          {(query ? (!filter || filter === "processes") && counts.processes > 0 : section === "processes" && department.canReadMap) &&
            <section aria-labelledby="department-processes-title">
              <h2 id="department-processes-title" className={query ? "department-group-title" : "sr-only"}>Process maps</h2>
              {!query && <div className="department-process-intro"><p>Map the work your department owns and keep handoffs clear.</p>
                <Link href="/process-landscape">View organisation process landscape <span aria-hidden="true">→</span></Link></div>}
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
          {(query ? (!filter || filter === "apps") && counts.apps > 0 : section === "apps") && <section aria-labelledby="department-apps-title">
            <h2 id="department-apps-title" className={query ? "department-group-title" : "sr-only"}>Apps</h2>
            {apps.length ? <ul className="module-resource-list department-resource-list">{apps.map((app) => {
              const editHref = withDepartmentContext(`/processes/${app.id}/edit`, context);
              const requestHref = withDepartmentContext(`/processes/${app.id}/request`, context);
              return <DepartmentResourceRow key={app.id} name={processTitle(app.name)}
                href={app.version !== null ? requestHref : app.canEdit ? editHref : undefined}
                action={app.version === null ? "Continue draft of" : canSubmit ? "Start request for" : "View form for"}
                description={app.purpose}
                status={app.version === null ? { label: "Draft", tone: "draft" } : {
                  label: "Published", tone: "ready", note: `v${app.version}${app.dirty ? " · Draft changes" : ""}`,
                }}
                secondary={app.version !== null && app.canEdit ? { label: app.dirty ? "Review draft" : "Edit app", href: editHref } : undefined} />;
            })}</ul> : <p className="department-empty muted">{canCreateApp ? "No apps yet. Create one to collect and route requests." :
              "Published request forms will appear here when they’re ready."}</p>}
          </section>}
          {emptyLibrary ? <section className="department-empty" aria-labelledby="department-library-title">
            <h2 id="department-library-title" className="sr-only">Library</h2>
            <p className="muted">{department.canManage ? "Use a template to add tools and their linked objects." :
              "Tools and shared objects available to you will appear here."}</p>
            {templatesDialog}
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
      <aside className="department-info" aria-labelledby="department-info-title">
        <h2 id="department-info-title">Department info</h2>
        <dl>
          <div><dt>Owner</dt><dd>{department.ownerName}</dd></div>
          <div><dt>Description</dt><dd className={`department-description${department.description ? "" : " muted"}`}>{department.description || "No description yet."}</dd></div>
        </dl>
      </aside>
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
        const href = object.id === "employees" ? `/objects/employees?module=${id}` :
          finance ? `/finance/${id}?view=${finance.view}` : team ? `/team/${id}?view=${teamView(team.id)}` : undefined;
        const agentAnchor = object.id === "contracts" ? "agent-upload" : object.id === "obligations" ? "agent-output" : null;
        const sources = agentAnchor ? department.agents.map((agent) => ({
          ...agent, href: withDepartmentContext(`/agents/${agent.id}#${agentAnchor}`, context),
        })) : [];
        return <DepartmentResourceRow key={object.id} name={object.name} description={object.description}
          href={href ? withDepartmentContext(href, context) : sources.length === 1 ? sources[0].href : undefined}>
          {sources.length > 1 && <details className="department-object-sources">
            <summary>Choose an agent<span className="sr-only"> for {object.name}</span></summary>
            <ul>{sources.map((agent) => <li key={agent.id}><Link className="text-link" href={agent.href}>{agent.name}</Link></li>)}</ul>
          </details>}
        </DepartmentResourceRow>;
      })}</ul>
    </section>}
  </>;
}
