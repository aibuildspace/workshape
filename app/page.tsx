import Link from "next/link";
import { HomeChat } from "@/components/home-chat";
import { HomeApps } from "@/components/home-apps";
import { Status } from "@/components/case-display";
import { Shell } from "@/components/shell";
import { requestManagerId } from "@/lib/accounts";
import { listPendingAgentReviews, listReturnedAgentFeedback } from "@/lib/agents";
import { processTitle } from "@/lib/process";
import { processTemplates } from "@/lib/process-templates";
import { listTeamWork } from "@/lib/team-tools";
import { requireActor } from "@/lib/web-auth";
import { listAssignedProcessQuestions, listCases, listEditableProcesses, listPublishedProcesses } from "@/lib/workflow";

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
  const agentReviews = listPendingAgentReviews(actor);
  const agentFeedback = listReturnedAgentFeedback(actor);
  const teamWork = listTeamWork(actor);
  const actionCount = actions.length + questions.length + agentReviews.reduce((count, agent) => count + agent.pendingCount, 0) +
    agentFeedback.reduce((count, agent) => count + agent.returnedCount, 0) +
    teamWork.actions.length + teamWork.documents.length + teamWork.dueDocuments.length;
  return <Shell actor={actor} section="home">
    <header className="home-heading">
      <h1>Welcome, {actor.name.split(" ")[0]}</h1>
      <HomeChat key={actor.id} actorId={actor.id} canCreate={canCreate} aiConfigured={Boolean(process.env.OPENAI_API_KEY)} />
    </header>
    <div className="home-grid">
        <HomeApps apps={apps} canSubmit={canSubmit} canCreate={canCreate} emptyState={canCreate && <div className="home-starters">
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
          </li>)}
            {agentReviews.slice(0, 5).map((agent) => <li key={`agent-${agent.id}`}>
              <Link href={`/agents/${agent.id}#agent-review`}><strong>{agent.name}</strong>
                <span>Review {agent.pendingCount} {agent.pendingCount === 1 ? "proposal" : "proposals"} · {agent.moduleName}</span></Link></li>)}
            {agentFeedback.slice(0, 5).map((agent) => <li key={`feedback-${agent.id}`}>
              <Link href={`/agents/${agent.id}#agent-review`}><strong>{agent.name}</strong>
                <span>{agent.returnedCount} {agent.returnedCount === 1 ? "proposal was" : "proposals were"} returned for changes · {agent.moduleName}</span></Link></li>)}
            {teamWork.actions.slice(0, 5).map((item) => <li key={`team-action-${item.id}`}>
              <Link href={`/team/${item.domainId}?view=actions`}><strong>{item.title}</strong>
                <span>Assigned action · {item.domainName}{item.dueDate ? ` · due ${item.dueDate}` : ""}</span></Link></li>)}
            {teamWork.documents.slice(0, 5).map((item) => <li key={`team-document-${item.id}`}>
              <Link href={`/team/${item.domainId}?view=${item.view}&document=${item.id}`}><strong>{item.title}</strong>
                <span>Document awaiting review · {item.domainName}</span></Link></li>)}
            {teamWork.dueDocuments.slice(0, 5).map((item) => <li key={`due-document-${item.id}`}>
              <Link href={`/team/${item.domainId}?view=registry&document=${item.id}`}><strong>{item.title}</strong>
                <span>{item.overdue ? "Document review overdue" : "Document review due soon"} · {item.reviewDueDate}</span></Link></li>)}</ul> : <div className="home-queue-empty">
            <span aria-hidden="true">✓</span>
            <p>No work needs your attention.</p>
          </div>}
        </section>
      </div>
    </div>
  </Shell>;
}
