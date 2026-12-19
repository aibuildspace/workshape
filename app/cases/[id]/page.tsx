import Link from "next/link";
import { notFound } from "next/navigation";
import { formatTimestamp, Status } from "@/components/case-display";
import { CaseDelegationForm, RevokeCaseDelegation } from "@/components/case-delegation";
import { ReviewForm } from "@/components/forms";
import { ToolHandoff } from "@/components/tool-handoff";
import { incidentHandoff } from "@/lib/tool-handoffs";
import { Shell } from "@/components/shell";
import { groupCaseHistory } from "@/lib/case-history";
import { needsHr, processTitle, type Draft } from "@/lib/process";
import { requireActor } from "@/lib/web-auth";
import { withWorkOrigin } from "@/lib/work-navigation";
import { caseRowsForWork, workFilters, workReturn } from "@/lib/work-queue";
import { caseDelegationCandidates, caseDetail, listCases, suggestedProcesses, WorkflowError } from "@/lib/workflow";

const confirmations = new Map([
  ["Work started", "Work started"],
  ["Resolved", "Resolution recorded"],
  ["Closed without resolution", "Case closed without resolution"],
  ["Approved", "Request approved"],
  ["Manager approved and sent to HR", "Request sent to HR"],
  ["Declined", "Request declined"],
  ["Information requested", "Question sent"],
  ["Information provided", "Response sent"],
  ["Review delegated", "Review delegated"],
  ["Delegation revoked", "Review returned to you"],
]);

export default async function CasePage({ params, searchParams }: PageProps<"/cases/[id]">) {
  const actor = await requireActor();
  const { id } = await params;
  const { from, return: returnQuery, reviewed } = await searchParams;
  let item;
  try { item = caseDetail(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const lastEvent = item.events.at(-1);
  const back = workReturn({ from, return: returnQuery }) ?? workReturn({ from: item.isRequester ? "mine" : "assigned" })!;
  const delegationCandidates = item.canDelegate ? caseDelegationCandidates(actor, id) : [];
  const nextProcesses = item.isRequester && (item.status === "approved" || item.status === "resolved") ? suggestedProcesses(item.processId) : [];
  const sendsToHr = item.status === "manager_review" && needsHr(item.definition, item.answers);
  const history = groupCaseHistory(item.events).toReversed();
  const question = item.status === "needs_information" && lastEvent?.kind === "Information requested" ? lastEvent : null;
  const confirmation = item.latestEventIsYours && lastEvent && reviewed === String(lastEvent.id) ? confirmations.get(lastEvent.kind) : undefined;
  const review = item.canReview && lastEvent;
  const handoff = !item.isRequester && item.definition.service && item.answers.request_type === "Incident" ? incidentHandoff(actor, id) : null;
  const reply = item.canRespond && lastEvent;
  const showControls = review || item.activeDelegation;
  const remaining = back.origin.from === "assigned" && (review || confirmation) ? caseRowsForWork(actor, listCases(actor),
    workFilters({ ...Object.fromEntries(new URLSearchParams(back.origin.return)), view: "assigned" }, true))
    .filter((row) => row.id !== id && !row.isRequester).slice(0, 6) : [];
  const waitingFor = item.status === "needs_information" ? item.assignedName ?? "the requester" : item.assignedName ?? "the assigned reviewer";
  const serviceStatus = item.status === "service_assigned" || item.status === "in_progress" ? item.status : undefined;
  const reviewLabel = serviceStatus ? "Handle case" : "Review request";
  const nextStep = !item.assignedName || reply ? null :
    serviceStatus ? review ? "You’re responsible for this case. Record the outcome or ask the requester for more information." :
      item.status === "in_progress" ? `${waitingFor} is working on your case.` : `Your case is assigned to ${waitingFor}.` :
    review ? sendsToHr ? `If you approve this request, ${item.hrReviewerName ?? "HR"} will make the final decision.`
      : "You’re assigned to make the decision." :
    item.status === "needs_information" ? `Waiting for ${waitingFor} to reply.` :
    `Waiting for ${waitingFor} to review this request.${sendsToHr ? ` If approved, it goes to ${item.hrReviewerName ?? "HR"} for a final decision.` : ""}`;
  const showOverview = confirmation || nextStep || reply;

  return <Shell actor={actor} section={back.origin.from === "home" ? "home" : "work"}>
    <div className="case-workspace">
      <Link href={back.href} className="text-link back-link">← {back.label}</Link>
      <header className="case-heading" id={showOverview ? undefined : "case-overview"}>
        <div className="case-title"><h1>{processTitle(item.name)}</h1><Status value={item.status} /></div>
        <dl className="case-meta">
          <div><dt>Case</dt><dd>#{item.id.slice(0, 8)}</dd></div>
          <div><dt>Requested by</dt><dd>{item.requesterName}</dd></div>
          <div><dt>Form version</dt><dd>{item.version}</dd></div>
        </dl>
      </header>

      {item.definition.service && (item.status === "resolved" || item.status === "closed") && lastEvent &&
        <section className="panel case-overview" id="service-outcome" aria-label="Service outcome">
          <h2>{item.status === "resolved" ? "Resolution" : "Reason for closing"}</h2>
          <blockquote className="case-question">{lastEvent.note}<footer>{lastEvent.actor_name} · {formatTimestamp(lastEvent.created_at)}</footer></blockquote>
        </section>}

      {showOverview && <section id="case-overview" className={`panel case-overview${reply ? " case-reply" : ""}`}
        aria-labelledby="case-overview-title" tabIndex={-1}>
        {confirmation ? <div role="status">
          <h2 id="case-overview-title">{confirmation}</h2>
          {nextStep && <p>{nextStep}</p>}
        </div> : <>
          <h2 id="case-overview-title">{reply ? "Reply to the reviewer" : "Next step"}</h2>
          {nextStep && <p>{nextStep}</p>}
        </>}
        {question && <blockquote className="case-question">
          {question.clarificationReason && <p className="field-hint">{question.clarificationReason}</p>}
          <p>{question.note}</p><footer>Asked by {question.actor_name}</footer>
        </blockquote>}
        {reply && <ReviewForm key={reply.id} id={id} eventId={reply.id} respond origin={back.origin} sendsToHr={false}
          hrReviewerName={item.hrReviewerName} fields={item.definition.fields} answers={item.answers} />}
        {confirmation && <div className="button-group case-overview-actions">
          {review ? <a className="button button-primary" href="#case-decision">{reviewLabel}</a> : remaining.length > 0 && <Link className="button button-primary"
            href={withWorkOrigin(`/cases/${remaining[0].id}`, back.origin)}>Review another case</Link>}
          <Link href={back.href} className={`button ${review || remaining.length ? "button-secondary" : "button-primary"}`}>
            Back to {back.label === "Work queue" ? "work queue" : back.label}</Link>
          <a className="button button-text" href="#case-history">View case history</a>
        </div>}
        {!confirmation && (review || question) && <div className="case-overview-actions">
          {review && <a className="button button-secondary" href="#case-decision">{reviewLabel}</a>}
          <a className="text-link" href="#case-history">Case history</a>
        </div>}
      </section>}

      <div className={`case-layout${showControls ? " has-controls" : ""}`}>
        <div className="panel case-record">
          <section className="case-section" aria-labelledby="case-answers-title">
            <h2 id="case-answers-title">Request details</h2>
            {item.events.some((event) => event.changes.length > 0) &&
              <p className="case-current-note">Earlier answers are in the case history.</p>}
            <dl className="answer-list">{item.definition.fields.map((field) => <div key={field.key}>
              <dt>{field.label}</dt><dd className={item.answers[field.key] ? undefined : "muted"}>{item.answers[field.key] || "Not provided"}</dd>
            </div>)}</dl>
          </section>
          {!review && handoff?.saved?.href && <div className="case-section">
            <Link className="text-link" href={handoff.saved.href}>View latest action</Link>
          </div>}
          {nextProcesses.length > 0 && <section className="case-section">
            <h2>Suggested next forms</h2>
            <ul className="suggested-processes">{nextProcesses.map(({ id: nextId, definition }) => <li key={nextId}>
              <Link className="text-link" href={`/processes/${nextId}/request`}>{processTitle(definition.name)} <span aria-hidden="true">→</span></Link>
            </li>)}</ul>
          </section>}
        </div>

        {showControls && <div className="panel case-controls">
          {review && <section id="case-decision" className="case-section case-review" tabIndex={-1} aria-labelledby="case-review-title">
            <h2 id="case-review-title">{reviewLabel}</h2>
            <ReviewForm key={review.id} id={id} eventId={review.id} respond={false} serviceStatus={serviceStatus}
              origin={back.origin} sendsToHr={sendsToHr} hrReviewerName={item.hrReviewerName} />
          </section>}
          {review && handoff && <div className="case-section"><ToolHandoff key={id} {...handoff} /></div>}
          {item.activeDelegation && <section className="case-section case-delegation">
            <h2>Delegated review</h2>
            <p>{item.activeDelegation.delegatorName} delegated this step to {item.activeDelegation.delegateName} until {formatTimestamp(item.activeDelegation.expiresAt)}.</p>
            {item.canRevokeDelegation && lastEvent && <><p className="field-hint">Reclaim the review to bring the decision back to you.</p>
              <RevokeCaseDelegation delegationId={item.activeDelegation.id} eventId={lastEvent.id} origin={back.origin} /></>}
          </section>}
          {item.canDelegate && lastEvent && <details className="case-section case-delegation">
            <summary>Delegate this review</summary>
            <CaseDelegationForm caseId={id} eventId={lastEvent.id} candidates={delegationCandidates} origin={back.origin} />
          </details>}
          {review && remaining.length > 0 && <details className="case-section case-other-reviews">
            <summary>Other cases in this queue</summary>
            <ul>{remaining.map((row) => <li key={row.id}>
              <Link className="text-link" href={withWorkOrigin(`/cases/${row.id}`, back.origin)}>
                {processTitle(row.name)} <small>{row.requesterName} · #{row.id.slice(0, 8)}</small>
              </Link>
            </li>)}</ul>
          </details>}
        </div>}

        <section id="case-history" className="panel case-section case-history" aria-labelledby="case-history-title" tabIndex={-1}>
          <h2 id="case-history-title">Case history</h2>
          <ol className="timeline">{history.map((entry) => entry.type === "clarification" ?
            <li key={entry.request.id} className="clarification-thread">
              <strong>Information requested {entry.response ? "and provided" : "· Awaiting response"}</strong>
              <span>{entry.request.actor_name} asked · <time dateTime={entry.request.created_at}>{formatTimestamp(entry.request.created_at)}</time></span>
              {question?.id === entry.request.id
                ? <a className="text-link" href="#case-overview">{reply ? "Read and reply to the question" : "Read the question"}</a>
                : <HistoryEventDetails event={entry.request} fields={item.definition.fields} />}
              {entry.response && <div className="clarification-reply">
                <strong>Response</strong>
                <span>{entry.response.actor_name} replied · <time dateTime={entry.response.created_at}>{formatTimestamp(entry.response.created_at)}</time></span>
                <HistoryEventDetails event={entry.response} fields={item.definition.fields} />
              </div>}
            </li> : <li key={entry.event.id}>
              <strong>{entry.event.kind}</strong>
              <span>{entry.event.actor_name} · <time dateTime={entry.event.created_at}>{formatTimestamp(entry.event.created_at)}</time></span>
              {item.definition.service && entry.event.id === lastEvent?.id && (item.status === "resolved" || item.status === "closed") ?
                <a className="text-link" href="#service-outcome">View outcome</a> :
                <HistoryEventDetails event={entry.event} fields={item.definition.fields} />}
            </li>)}</ol>
          {item.delegationHistory.length > 0 && <details className="case-delegation-history">
            <summary>Delegation history ({item.delegationHistory.length})</summary>
            <ul>{item.delegationHistory.map((entry) => <li key={entry.id}>
              <strong>{entry.delegatorName} → {entry.delegateName}</strong>
              <span>Started {formatTimestamp(entry.createdAt)} · Expiry {formatTimestamp(entry.expiresAt)}</span>
              <span>{entry.endKind === "revoked" ? "Reclaimed" : entry.endKind === "expired" ? "Expired" :
                entry.endKind === "decision" ? "Delegate acted" : entry.endedAt ? "Ended" : "Active"}</span>
            </li>)}</ul>
          </details>}
        </section>
      </div>
    </div>
  </Shell>;
}

type CaseEvent = ReturnType<typeof caseDetail>["events"][number];

function HistoryEventDetails({ event, fields }: { event: CaseEvent; fields: Draft["fields"] }) {
  return <>
    {event.clarificationReason && <p className="field-hint">Reason: {event.clarificationReason}</p>}
    {event.note && <p>{event.note}</p>}
    {event.changes.length > 0 && <dl className="answer-changes">{event.changes.map((change) => {
      const label = fields.find((field) => field.key === change.key)?.label ?? change.key;
      return <div key={change.key}><dt>{label}</dt><dd>
        <span>Before: {change.before || "Not provided"}</span><span>Now: {change.after || "Not provided"}</span>
      </dd></div>;
    })}</dl>}
  </>;
}
