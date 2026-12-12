import Link from "next/link";
import { openNotification } from "../actions";
import { formatDate, Status } from "@/components/case-display";
import { Shell } from "@/components/shell";
import { WorkQueueFilters } from "@/components/work-queue-filters";
import { requestManagerId } from "@/lib/accounts";
import { publishedAppRegisterHref } from "@/lib/app-register";
import { processTitle } from "@/lib/process";
import { workDate } from "@/lib/team-tools";
import { requireActor } from "@/lib/web-auth";
import { caseRowsForWork, dueFilters, filterAssignedWork, listAssignedWork, workFilterParams, workFilters, workKinds } from "@/lib/work-queue";
import { listCases, listDomains, listNotifications, listPublishedProcesses, statuses } from "@/lib/workflow";

export default async function WorkQueue({ searchParams }: PageProps<"/work">) {
  const actor = await requireActor();
  const query = await searchParams;
  const cases = listCases(actor);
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
  const visibleWork = filters.view === "assigned" ? filterAssignedWork(assigned, filters, visibleCases, departments) : [];
  const alerts = listNotifications(actor);
  const returnParams = workFilterParams(filters).toString();
  const filtered = Boolean(filters.query || filters.department || filters.status !== "all" || filters.kind !== "all" || filters.due !== "all");
  const today = workDate();
  const canStartRequest = Boolean(requestManagerId(actor)) && listPublishedProcesses().length > 0;

  function caseHref(id: string) {
    return `/cases/${id}?from=${filters.view}${returnParams ? `&return=${encodeURIComponent(returnParams)}` : ""}`;
  }

  return <Shell actor={actor} section="work">
    {query.notice === "delegated" && <p className="notice success" role="status">Your delegated review decision was recorded. The case is no longer assigned to you.</p>}
    <header className="workspace-heading queue-heading">
      <h1>Work queue</h1>
      <div className="workspace-toolbar queue-toolbar">
        <nav className="workspace-views" aria-label="Work views">
          <Link href="/work" aria-current={filters.view === "assigned" ? "page" : undefined}>Needs action
            {assigned.length > 0 && <span className="queue-count">{assigned.length}</span>}</Link>
          <Link href="/work?view=mine" aria-current={filters.view === "mine" ? "page" : undefined}>My requests</Link>
          {canReview && <Link href="/work?view=history" aria-current={filters.view === "history" ? "page" : undefined}>Review cases</Link>}
        </nav>
        <Link href={publishedAppRegisterHref} className="button button-primary">{canStartRequest ? "Start a request" : "Browse apps"}</Link>
      </div>
    </header>
    {alerts.length > 0 && <details className="panel notification-panel">
      <summary>New activity <span className="queue-count">{alerts.length}</span></summary>
      <ul>{alerts.map((item) => <li key={item.id}><form action={openNotification.bind(null, item.id)}>
        <button type="submit" className="button button-text">{item.kind} · Open case</button>
      </form></li>)}</ul>
    </details>}
    <section className="panel workspace-surface work-list-panel" aria-label={filters.view === "assigned" ? "Assigned work" : "Requests"}>
      <div className="case-table-toolbar work-filters">
        <WorkQueueFilters key={returnParams} filters={filters} kinds={Object.entries(workKinds)}
          departments={availableDepartments} dueDates={Object.entries(dueFilters)} statuses={Object.entries(statuses)} filtered={filtered} />
        {(filters.view !== "assigned" || visibleCases.length > 0) &&
          <a className="button button-secondary" href={`/work/export${returnParams ? `?${returnParams}` : ""}`}>Export cases</a>}
      </div>
      {filters.view === "assigned" ? <>
        <p className="case-table-count" role="status">{visibleWork.length} {visibleWork.length === 1 ? "item" : "items"} in this view</p>
        {visibleWork.length > 0 ? <ul className="assigned-work-list">
          {visibleWork.map((item) => {
            const department = item.departmentId && departments.get(item.departmentId);
            const overdue = item.due && item.due < today;
            const waiting = item.caseRow && Date.now() - Date.parse(item.caseRow.updatedAt) >= 2 * 24 * 60 * 60 * 1000;
            return <li key={item.id}>
              <Link href={item.caseRow ? caseHref(item.id) : item.href}>
                <div className="assigned-work-copy">
                  <span className="assigned-work-type">{workKinds[item.kind]}{department ? ` · ${department}` : ""}</span>
                  <strong>{item.title}</strong>
                  <small>{item.detail}{item.caseRow ? ` · #${item.id.slice(0, 8)}` : ""}</small>
                </div>
                <div className="assigned-work-state">
                  {item.due && <span className={overdue ? "assigned-work-overdue" : undefined}>
                    {overdue ? "Overdue" : "Due"} <time dateTime={item.due}>{formatDate(item.due)}</time>
                  </span>}
                  {item.caseRow && <Status value={item.caseRow.status} />}
                  {waiting && <span className="assigned-work-overdue">Waiting on you for 2+ days</span>}
                </div>
                <span className="assigned-work-arrow" aria-hidden="true">→</span>
              </Link>
            </li>;
          })}
        </ul> : <div className="empty"><h2>{filtered ? "No work matches these filters" : "Nothing needs your attention"}</h2></div>}
      </> : <>
        <p className="case-table-count" role="status">{visibleCases.length} {visibleCases.length === 1 ? "case" : "cases"} in this view</p>
        {visibleCases.length ? <div className="case-table-scroll" role="region" aria-label="Cases table" tabIndex={0}><table className="case-table work-case-table">
          <caption className="sr-only">Cases you can access</caption>
          <thead><tr><th scope="col">Process</th><th scope="col">Requested by</th><th scope="col">Status</th>
            <th scope="col">Assigned to</th><th scope="col">Updated</th></tr></thead>
          <tbody>{visibleCases.map((item) => <tr key={item.id}>
            <td><Link className="text-link work-case-link" href={caseHref(item.id)}>
              {processTitle(item.name)}<small>#{item.id.slice(0, 8)}</small></Link>
              <small className="row-compact-meta">{item.requesterName} · <time dateTime={item.updatedAt}>{formatDate(item.updatedAt)}</time></small>
              {!item.needsAction && item.assignedName && <small className="row-compact-meta">Assigned to {item.assignedName}</small>}
              {item.needsAction && item.delegatedByName && <small className="row-compact-meta">Delegated by {item.delegatedByName}</small>}</td>
            <td>{item.requesterName}</td>
            <td><Status value={item.status} /></td>
            <td>{item.needsAction ? "You" : item.assignedName ?? "—"}</td>
            <td><time dateTime={item.updatedAt}>{formatDate(item.updatedAt)}</time></td>
          </tr>)}</tbody>
        </table></div> : <div className="empty">
          <h2>{filtered ? "No cases match these filters" : filters.view === "mine" ? "You haven’t submitted any requests" : "No other review cases"}</h2>
        </div>}
      </>}
    </section>
  </Shell>;
}
