import { RecordRow } from "@/components/record-row";
import Link from "next/link";
import { ChevronRight, Inbox, Plus } from "lucide-react";
import { openNotification } from "../actions";
import { formatDate, Status } from "@/components/case-display";
import { Shell } from "@/components/shell";
import { WorkDeadline } from "@/components/work-deadline";
import { WorkQueueFilters } from "@/components/work-queue-filters";
import { requestManagerId } from "@/lib/accounts";
import { publishedAppRegisterHref } from "@/lib/app-register";
import { processTitle } from "@/lib/process";
import { workDate } from "@/lib/team-tools";
import { requireActor } from "@/lib/web-auth";
import { withWorkOrigin, type WorkOrigin } from "@/lib/work-navigation";
import { caseRowsForWork, dueFilters, filterAssignedWork, listAssignedWork, workFilterParams,
  workFilters, workKinds, workQueueHref, type WorkFilters } from "@/lib/work-queue";
import { availableServiceForms, listCases, listDomains, listNotifications, listPublishedProcesses, statuses } from "@/lib/workflow";

export default async function WorkQueue({ searchParams }: PageProps<"/work">) {
  const actor = await requireActor();
  const query = await searchParams;
  const cases = listCases(actor, true);
  const canReview = actor.role !== "employee" || cases.some((item) => !item.needsAction && !item.isRequester);
  const filters = workFilters(query, canReview);
  const assigned = listAssignedWork(actor, cases);
  const visibleCases = caseRowsForWork(actor, cases, filters);
  const departments = new Map(listDomains().map(({ id, name }) => [id, name]));
  const assignedDepartmentIds = new Set(assigned.map((item) => item.departmentId));
  const availableDepartments = [...departments].filter(([id]) => assignedDepartmentIds.has(id));
  if (filters.department && !availableDepartments.some(([id]) => id === filters.department)) {
    availableDepartments.push([filters.department, "Selected department"]);
  }
  const today = workDate();
  const visibleWork = filters.view === "assigned" ? filterAssignedWork(assigned, filters, visibleCases, departments, today) : [];
  const transitionDepartments = new Set(visibleWork.flatMap(item =>
    item.kind === "lifecycle" && item.departmentId ? [item.departmentId] : []));
  const alerts = listNotifications(actor);
  const returnParams = workFilterParams(filters).toString();
  const canStartRequest = availableServiceForms(actor).size > 0 || Boolean(requestManagerId(actor) &&
    listPublishedProcesses().some((app) => !app.definition.service));
  const clearHref = workQueueHref(workFilters({ view: filters.view }, canReview));
  const filtersInUse: { label: string; reset: Partial<WorkFilters> }[] = [];
  if (filters.query) filtersInUse.push({ label: `Search: ${filters.query}`, reset: { query: "" } });
  if (filters.department) filtersInUse.push({ label: departments.get(filters.department) ?? "Selected department", reset: { department: "" } });
  if (filters.kind !== "all") filtersInUse.push({ label: workKinds[filters.kind], reset: { kind: "all" } });
  if (filters.due !== "all") filtersInUse.push({ label: dueFilters[filters.due], reset: { due: "all" } });
  if (filters.status !== "all") filtersInUse.push({ label: statuses[filters.status], reset: { status: "all" } });
  const filtered = filtersInUse.length > 0;

  const origin: WorkOrigin = { from: filters.view, return: returnParams };
  const openWork = (href: string) => withWorkOrigin(href, origin);

  return <Shell actor={actor} section="work">
    {query.notice === "delegated" && <p className="notice success" role="status">Your delegated review decision was recorded. The case is no longer assigned to you.</p>}
    <header className="workspace-heading catalog-heading">
      <h1>Work queue</h1>
      <Link href={publishedAppRegisterHref} className="button button-primary">{canStartRequest && <Plus size={16} />}{canStartRequest ? "Start a request" : "Browse forms"}</Link>
    </header>
    <nav className="workspace-view-nav work-view-nav" aria-label="Work views">
      <Link href="/work" aria-current={filters.view === "assigned" ? "page" : undefined}>Needs action
        {assigned.length > 0 && <span className="queue-count">{assigned.length}</span>}</Link>
      <Link href="/work?view=mine" aria-current={filters.view === "mine" ? "page" : undefined}>My requests</Link>
      {canReview && <Link href="/work?view=history" aria-current={filters.view === "history" ? "page" : undefined}>Review cases</Link>}
    </nav>
    {alerts.length > 0 && <details className="panel notification-panel">
      <summary>Case notifications <span className="queue-count">{alerts.length}</span></summary>
      <ul>{alerts.map((item) => <li key={item.id}><form action={openNotification.bind(null, item.id, origin)}>
        <button type="submit" className="button button-text">{item.kind} · <time dateTime={item.createdAt}>{formatDate(item.createdAt)}</time></button>
      </form></li>)}</ul>
    </details>}
    <section className="work-list-panel" aria-label={filters.view === "assigned" ? "Assigned work" : "Requests"}>
      <div className="queue-toolbar">
        {filters.view === "assigned" && <nav className="work-date-shortcuts" aria-label="Due date shortcuts">
          {(["all", "overdue", "upcoming"] as const).map((due) => <Link key={due} scroll={false}
            href={workQueueHref({ ...filters, due })} aria-current={filters.due === due ? "page" : undefined}>
            {due === "all" ? "Any due date" : dueFilters[due]}</Link>)}
        </nav>}
        <div className="work-filters">
          <WorkQueueFilters key={returnParams} clearSearchHref={workQueueHref({ ...filters, query: "" })} filters={filters} kinds={Object.entries(workKinds)}
            departments={availableDepartments} dueDates={Object.entries(dueFilters)} statuses={Object.entries(statuses)} />
        </div>
      </div>
      {filtered && <div className="work-active-filters" role="group" aria-label="Active filters">
        {filtersInUse.map(({ label, reset }) => <Link key={Object.keys(reset)[0]} scroll={false}
          href={workQueueHref({ ...filters, ...reset })} aria-label={`Remove filter ${label}`}>{label}<span aria-hidden="true">×</span></Link>)}
        <Link href={clearHref} scroll={false}>Clear all</Link>
      </div>}
      <div className="work-results">
        <div className="work-result-heading" data-count-only={filters.view === "assigned" && !visibleCases.length && !filtered}>
          <p role="status">{filters.view === "assigned"
            ? `${visibleWork.length} ${visibleWork.length === 1 ? "item" : "items"}`
            : `${visibleCases.length} ${visibleCases.length === 1 ? "case" : "cases"}`}</p>
          {(filters.view !== "assigned" || visibleCases.length > 0) &&
            <a className="text-link" href={`/work/export${returnParams ? `?${returnParams}` : ""}`}>Export cases</a>}
        </div>
        {filters.view === "assigned" ? <>
          {[...transitionDepartments].map(id => <Link key={id} className="text-link hr-work-lookup"
            href={openWork(`/hr/${id}?view=tasks`)}>Match plans to employees · {departments.get(id)}</Link>)}
          {visibleWork.length > 0 ? <ul className="assigned-work-list">
            {visibleWork.map((item) => {
              const department = item.departmentId && departments.get(item.departmentId);
              const waiting = item.caseRow && Date.now() - Date.parse(item.caseRow.updatedAt) >= 2 * 24 * 60 * 60 * 1000;
              return <li key={item.id}>
                <Link href={openWork(item.href)}>
                  <div className="assigned-work-copy">
                    <span className="assigned-work-type">{workKinds[item.kind]}{department ? ` · ${department}` : ""}</span>
                    <strong>{item.title}</strong>
                    {item.kind !== "action" && <small>{item.detail}{item.caseRow ? ` · #${item.id.slice(0, 8)}` : ""}</small>}
                  </div>
                  <div className="assigned-work-state">
                    {item.due && <WorkDeadline due={item.due} today={today} />}
                    {item.caseRow && <Status value={item.caseRow.status} />}
                    {waiting && <span className="assigned-work-overdue">Waiting on you for 2+ days</span>}
                  </div>
                  <ChevronRight className="assigned-work-arrow" aria-hidden="true" size={16} />
                </Link>
              </li>;
            })}
          </ul> : <div className="empty">
            <Inbox aria-hidden="true" size={26} />
            <h2>{filtered ? "No work matches these filters" : "Nothing needs your attention"}</h2>
            <p>{filtered ? "Try a broader search or remove the filters to see your assigned work." :
              "New assignments will appear here. You can still check the progress of requests you’ve submitted."}</p>
            <Link className="text-link" href={filtered ? clearHref : "/work?view=mine"}>{filtered ? "Clear filters" : "View my requests"}</Link>
          </div>}
        </> : <>
          {visibleCases.length ? <div className="case-table-scroll" role="region" aria-label="Cases table" tabIndex={0}><table className="case-table work-case-table">
            <caption className="sr-only">Cases you can access</caption>
            <thead><tr><th scope="col">Process</th><th scope="col">Requested by</th><th scope="col">Status</th>
              <th scope="col">Assigned to</th><th scope="col">Updated</th></tr></thead>
            <tbody>{visibleCases.map((item) => <RecordRow key={item.id}>
              <td><Link data-row-action className="text-link work-case-link" href={openWork(`/cases/${item.id}`)}>
                {processTitle(item.name)}<small>#{item.id.slice(0, 8)}</small></Link>
                {item.service && <small className="service-case-summary">{item.service.type} · {item.service.urgency} · {item.service.summary}</small>}
                <small className="row-compact-meta">{item.requesterName} · <time dateTime={item.updatedAt}>{formatDate(item.updatedAt)}</time></small>
                {!item.needsAction && item.assignedName && <small className="row-compact-meta">Assigned to {item.assignedName}</small>}
                {item.needsAction && item.delegatedByName && <small className="row-compact-meta">Delegated by {item.delegatedByName}</small>}</td>
              <td>{item.requesterName}</td>
              <td><Status value={item.status} /></td>
              <td>{item.needsAction ? "You" : item.assignedName ?? "—"}</td>
              <td><time dateTime={item.updatedAt}>{formatDate(item.updatedAt)}</time></td>
            </RecordRow>)}</tbody>
          </table></div> : <div className="empty">
            <Inbox aria-hidden="true" size={26} />
            <h2>{filtered ? "No cases match these filters" : filters.view === "mine" ? "You haven’t submitted any requests" : "No other review cases"}</h2>
            <p>{filtered ? "Try a broader search or remove the filters." : filters.view === "mine" ?
              "Requests you submit will appear here with their current status and reviewer." :
              "Cases you’ve participated in remain available here after they leave your action queue."}</p>
            <Link className="text-link" href={filtered ? clearHref : filters.view === "mine" ? publishedAppRegisterHref : "/work"}>
              {filtered ? "Clear filters" : filters.view === "mine" ? "Find a request form" : "View assigned work"}</Link>
          </div>}
        </>}
      </div>
    </section>
  </Shell>;
}
