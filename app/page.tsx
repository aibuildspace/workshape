import Link from "next/link";
import { HomeChat } from "@/components/home-chat";
import { HomeApps } from "@/components/home-apps";
import { Status } from "@/components/case-display";
import { Shell } from "@/components/shell";
import { requestManagerId } from "@/lib/accounts";
import { processTitle } from "@/lib/process";
import { requireActor } from "@/lib/web-auth";
import { listAssignedProcessQuestions, listCases, listEditableProcesses, listPublishedProcesses } from "@/lib/workflow";

export default async function HomePage() {
  const actor = await requireActor();
  const canSubmit = Boolean(requestManagerId(actor));
  const editable = new Set(listEditableProcesses(actor).map((item) => item.id));
  const apps = listPublishedProcesses().map((item) => ({
    id: item.id, name: processTitle(item.definition.name), purpose: item.definition.purpose,
    ownerName: item.ownerName, version: item.version, canEdit: editable.has(item.id),
  })).sort((a, b) => a.name.localeCompare(b.name));
  const actions = listCases(actor).filter((item) => item.needsAction);
  const questions = listAssignedProcessQuestions(actor);
  const actionCount = actions.length + questions.length;
  return <Shell actor={actor} section="home">
    <header className="home-heading">
      <h1>What can I help with, {actor.name.split(" ")[0]}?</h1>
      <p>{process.env.OPENAI_API_KEY ? "Ask about an app or find the next step for your work." :
        "Open an app or pick up a task."}</p>
      {process.env.OPENAI_API_KEY && <HomeChat />}
    </header>
    <div className={`home-grid${actionCount > 0 ? " has-actions" : ""}`}>
      <HomeApps apps={apps} canCreate={actor.role === "function_owner"} />
      <div className="home-side">
        <section className="home-actions" aria-labelledby="home-actions-title">
          <div className="home-panel-heading"><div><p className="home-eyebrow">Your work</p><h2 id="home-actions-title">Waiting on you</h2></div>
            <Link className="text-link" href="/work">View all <span aria-hidden="true">→</span></Link></div>
          {actionCount ? <ul className="home-action-list">
            {questions.slice(0, 5).map((item) => <li key={`question-${item.id}`}>
              <Link href={`/questions/${item.id}`}><strong>{processTitle(item.processName)}</strong>
                <span>Answer draft question: {item.question}</span></Link></li>)}
            {actions.slice(0, Math.max(0, 5 - questions.length)).map((item) => <li key={item.id}>
            <Link href={`/cases/${item.id}?from=home`}><strong>{processTitle(item.name)}</strong>
              <span>{item.isRequester ? "Provide information" : item.delegatedByName ?
                `Delegated review from ${item.delegatedByName}` : `Review request from ${item.requesterName}`}</span>
              <Status value={item.status} /></Link>
          </li>)}</ul> : <div className="home-action-empty"><strong>You’re all caught up</strong><p>New approvals and tasks will appear here.</p></div>}
          <div className="home-action-links">
            {canSubmit && <Link className="text-link" href="/processes">Start a request <span aria-hidden="true">→</span></Link>}
            {actor.role === "function_owner" && <Link className="text-link" href="/processes/new">Create an app <span aria-hidden="true">→</span></Link>}
          </div>
        </section>

      </div>
    </div>
  </Shell>;
}
