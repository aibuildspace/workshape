import Link from "next/link";
import { HomeChat } from "@/components/home-chat";
import { HomeApps } from "@/components/home-apps";
import { Status } from "@/components/case-display";
import { Shell } from "@/components/shell";
import { requestManagerId } from "@/lib/accounts";
import { managementHighlights } from "@/lib/management";
import { processTitle } from "@/lib/process";
import { processTemplates } from "@/lib/process-templates";
import { requireActor } from "@/lib/web-auth";
import { listAssignedProcessQuestions, listCases, listEditableProcesses, listManagedProcesses, listPublishedProcesses } from "@/lib/workflow";

export default async function HomePage() {
  const actor = await requireActor();
  const canCreate = actor.role === "function_owner";
  const canSubmit = Boolean(requestManagerId(actor));
  const editable = new Set(listEditableProcesses(actor).map((item) => item.id));
  const apps = listPublishedProcesses().map((item) => ({
    id: item.id, name: processTitle(item.definition.name), purpose: item.definition.purpose,
    ownerName: item.ownerName, version: item.version, canEdit: editable.has(item.id),
  })).sort((a, b) => a.name.localeCompare(b.name));
  const actions = listCases(actor).filter((item) => item.needsAction);
  const questions = listAssignedProcessQuestions(actor);
  const actionCount = actions.length + questions.length;
  const managed = actor.role === "function_owner" || actor.role === "hr" ? listManagedProcesses(actor) : [];
  const processSignals = managementHighlights(managed, canCreate);
  return <Shell actor={actor} section="home">
    <header className="home-heading">
      <h1>Workspace</h1>
      {canCreate && <Link className="button button-primary" href="/processes/new"><span aria-hidden="true">+</span> New process</Link>}
    </header>
    <div className="home-grid">
      <div className="home-main">
        <HomeChat key={actor.id} aiConfigured={Boolean(process.env.OPENAI_API_KEY)} />
        <HomeApps apps={apps} canSubmit={canSubmit} emptyState={canCreate && <div className="home-starters">
          <h3>Start with a template</h3>
          <ul className="home-starter-list">
            {processTemplates.map((template) => <li key={template.id}>
              <Link href={`/processes/new?template=${template.id}`}>
                <span><strong>{template.title}</strong><small>{template.route}</small></span>
                <span className="home-starter-arrow" aria-hidden="true">→</span>
              </Link>
            </li>)}
          </ul>
        </div>} />
      </div>
      <div className="home-side">
        <section className="panel home-actions" aria-labelledby="home-actions-title">
          <div className="home-panel-heading">
            <div className="home-action-heading"><h2 id="home-actions-title">Needs attention</h2>
              {actionCount > 0 && <span className="home-action-count" aria-label={`${actionCount} assigned`}>{actionCount}</span>}</div>
            <Link className="text-link" href="/work">Work queue <span aria-hidden="true">→</span></Link>
          </div>
          {actionCount ? <ul className="home-action-list">
            {questions.slice(0, 5).map((item) => <li key={`question-${item.id}`}>
              <Link href={`/questions/${item.id}`}><strong>{processTitle(item.processName)}</strong>
                <span>Answer draft question: {item.question}</span></Link></li>)}
            {actions.slice(0, Math.max(0, 5 - questions.length)).map((item) => <li key={item.id}>
            <Link href={`/cases/${item.id}?from=home`}><strong>{processTitle(item.name)}</strong>
              <span>{item.isRequester ? "Provide information" : item.delegatedByName ?
                `Delegated review from ${item.delegatedByName}` : `Review request from ${item.requesterName}`}</span>
              <Status value={item.status} /></Link>
          </li>)}</ul> : <div className="home-queue-empty">
            <span aria-hidden="true">✓</span>
            <p>No requests or draft questions need your action.</p>
          </div>}
        </section>
        {managed.length > 0 && <section className="panel home-process-signals" aria-labelledby="home-process-signals-title">
          <div className="home-panel-heading"><h2 id="home-process-signals-title">Process health</h2>
            <Link className="text-link" href="/manage">Management <span aria-hidden="true">→</span></Link></div>
          {processSignals.length ? <ul className="home-action-list">{processSignals.slice(0, 3).map((signal) =>
            <li key={signal.processId}><Link href={signal.href}><strong>{processTitle(signal.processName)}</strong>
              <span>{signal.title}</span></Link></li>)}</ul> :
            <p className="home-action-empty">No open draft questions, unpublished changes, or cases waiting 48 hours.</p>}
        </section>}
      </div>
    </div>
  </Shell>;
}
