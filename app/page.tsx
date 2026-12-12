import Link from "next/link";
import { AskWorkshapeButton } from "@/components/ai-sidebar";
import { HomeApps } from "@/components/home-apps";
import { formatDate, Status } from "@/components/case-display";
import { Shell } from "@/components/shell";
import { requestManagerId } from "@/lib/accounts";
import { publishedAppRegisterHref } from "@/lib/app-register";
import { processTitle } from "@/lib/process";
import { requireActor } from "@/lib/web-auth";
import { listCases, listDomains, listEditableProcesses, listPublishedProcesses } from "@/lib/workflow";
import { listAssignedWork } from "@/lib/work-queue";


export default async function HomePage() {
  const actor = await requireActor();
  const canCreate = actor.role === "function_owner";
  const canSubmit = Boolean(requestManagerId(actor));
  const drafts = listEditableProcesses(actor).filter((item) => item.version === null || item.dirty).slice(0, 3);
  const apps = listPublishedProcesses();
  const cases = listCases(actor);
  const recentRequests = cases.filter((item) => item.isRequester && !item.needsAction).slice(0, 3);
  const attention = listAssignedWork(actor, cases);
  const departments = new Map(listDomains().map(({ id, name }) => [id, name]));
  const firstName = actor.name.trim().split(/\s+/)[0];
  const primaryAction = canCreate ? { href: "/processes/new", label: "New app" } :
    { href: publishedAppRegisterHref, label: canSubmit && apps.length ? "Start a request" : "Browse apps" };

  return <Shell actor={actor} section="home">
    <div className="dashboard">
      <header className="dashboard-header">
        <h1>Welcome, {firstName}</h1>
        <div className="dashboard-actions">
          <Link className="button button-text" href="/work?view=mine">My requests</Link>
          <AskWorkshapeButton />
          <Link className="button button-primary" href={primaryAction.href}>{primaryAction.label}</Link>
        </div>
      </header>
      <div className="dashboard-grid">
        <div className="dashboard-stack">
          <section className="dashboard-panel" aria-labelledby="dashboard-attention">
            <div className="dashboard-panel-header">
              <h2 id="dashboard-attention">Needs attention {attention.length > 0 &&
                <span className="dashboard-count" aria-label={`${attention.length} ${attention.length === 1 ? "item" : "items"}`}>{attention.length}</span>}</h2>
              <Link className="text-link" href="/work">Work queue <span aria-hidden="true">→</span></Link>
            </div>
            {attention.length ? <ul className="dashboard-list">
              {attention.slice(0, 5).map((item) => {
                const department = item.departmentId && departments.get(item.departmentId);
                return <li key={item.id}>
                  <Link href={item.caseRow ? `${item.href}?from=home` : item.href}>
                    <span className="dashboard-row-copy"><strong>{item.title}</strong>
                      <small>{item.detail}{department ? ` · ${department}` : ""}{item.due ? ` · Due ${formatDate(item.due)}` : ""}</small></span>
                    {item.caseRow ? <Status value={item.caseRow.status} /> : <span className="dashboard-arrow" aria-hidden="true">→</span>}
                  </Link>
                </li>;
              })}
            </ul> : <div className="dashboard-empty"><span className="dashboard-check" aria-hidden="true">✓</span>
              <p>No work needs your attention.</p></div>}
          </section>
          {recentRequests.length > 0 && <section className="dashboard-panel" aria-labelledby="dashboard-requests">
            <div className="dashboard-panel-header"><h2 id="dashboard-requests">Recent requests</h2></div>
            <ul className="dashboard-list">{recentRequests.map((item) => <li key={item.id}>
              <Link href={`/cases/${item.id}?from=home`}>
                <span className="dashboard-row-copy"><strong>{processTitle(item.name)}</strong>
                  <small>Updated <time dateTime={item.updatedAt}>{formatDate(item.updatedAt)}</time></small></span>
                <Status value={item.status} />
              </Link>
            </li>)}</ul>
          </section>}
          {drafts.length > 0 && <section className="dashboard-panel" aria-labelledby="dashboard-drafts">
            <div className="dashboard-panel-header"><h2 id="dashboard-drafts">Continue a draft</h2></div>
            <ul className="dashboard-list">{drafts.map((item) => <li key={item.id}>
              <Link href={`/processes/${item.id}/edit`}>
                <span className="dashboard-row-copy"><strong>{processTitle(item.name)}</strong>
                  <small>{item.version === null ? "Unpublished" : `Changes to version ${item.version}`}</small></span>
                <span className="dashboard-arrow" aria-hidden="true">→</span>
              </Link>
            </li>)}</ul>
          </section>}
        </div>
        <HomeApps apps={apps.slice(0, 4).map((item) => ({
          id: item.id, name: processTitle(item.definition.name), purpose: item.definition.purpose,
        }))} canCreate={canCreate} canSubmit={canSubmit} showTemplates={!drafts.length} />
      </div>
    </div>
  </Shell>;
}
