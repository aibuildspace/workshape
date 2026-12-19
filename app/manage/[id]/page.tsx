import { redirect } from "next/navigation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Shell } from "@/components/shell";
import { managementSignals } from "@/lib/management";
import { requireActor } from "@/lib/web-auth";
import { managedClarificationReasons, managedProcess, managedProcessTrends, WorkflowError } from "@/lib/workflow";

function displayCount(value: number | null) {
  return value === null ? "Fewer than 5" : String(value);
}

export default async function ManagedProcessPage({ params }: PageProps<"/manage/[id]">) {
  if (process.env.WORKSHAPE_SHOW_MANAGEMENT !== "1") redirect("/processes");
  const actor = await requireActor();
  const { id } = await params;
  let item;
  let trends;
  let reasons;
  try { item = managedProcess(actor, id); trends = managedProcessTrends(actor, id);
    reasons = managedClarificationReasons(actor, id); }
  catch (error) { if (error instanceof WorkflowError && error.status === 404) notFound(); throw error; }
  const statusRows = item.service ? [
    ["Assigned", item.service.assigned], ["In progress", item.service.inProgress],
    ["Waiting for information", item.needsInformation], ["Resolved", item.service.resolved],
    ["Closed without resolution", item.service.closed],
  ] as const : [
    ["Manager review", item.managerReview], ["HR review", item.hrReview],
    ["Waiting for information", item.needsInformation], ["Approved", item.approved], ["Declined", item.declined],
  ] as const;
  const signals = managementSignals(item, actor.role === "function_owner");
  return <Shell actor={actor} section="manage">
    <Link className="text-link back-link" href="/manage">← Management</Link>
    <header className="workspace-heading"><div><h1>{item.name}</h1><p className="muted">Owned by {item.ownerName} · {item.version === null ? "Draft" : `Published version ${item.version}`}</p></div>
      <Link className="button button-primary" href={`/processes/${item.id}/edit?from=manage`}>Open editor</Link></header>
    <dl className="manage-summary" aria-label="Process summary">
      <div><dt>Cases, all versions</dt><dd>{item.totalCases}</dd></div>
      <div><dt>Active cases</dt><dd>{item.activeCases}</dd></div>
      <div><dt>Inactive for 48h+</dt><dd>{item.waiting48h}</dd></div>
      <div><dt>Needed clarification</dt><dd>{item.clarifiedCases}</dd></div>
    </dl>
    <div className="manage-detail-grid">
      <section id="management-current-status" className="panel manage-detail-panel"><h2>Case status</h2>
        <dl className="manage-status-list">{statusRows.map(([label, count]) => <div key={label}><dt>{label}</dt><dd>{count}</dd></div>)}</dl>
        <p className="field-hint">Inactivity counts open cases with no update for at least two days.</p>
      </section>
      <section className="panel manage-detail-panel"><h2>Publication and draft</h2>
        <dl className="manage-status-list"><div><dt>Publication</dt><dd>{item.version === null ? "Draft" : item.hasUnpublishedChanges ? "Draft changes to review" : "Current"}</dd></div>
          <div><dt>Open draft questions</dt><dd>{item.openQuestions}</dd></div></dl>
        {signals.length > 0 && <ul className="manage-guidance-list">{signals.map((signal) => <li key={signal.title}>
          <Link className="text-link" href={signal.href}>{signal.title}</Link><p>{signal.detail}</p>
        </li>)}</ul>}
      </section>
    </div>
    <div className="manage-detail-grid manage-trends">
      <section className="panel manage-detail-panel" aria-labelledby="management-monthly-title">
        <h2 id="management-monthly-title">Activity by month</h2>
        <p className="muted">Submissions and completed cases in the last six UTC calendar months.</p>
        <div className="case-table-scroll" role="region" aria-label="Monthly process activity" tabIndex={0}><table className="case-table manage-trend-table">
          <thead><tr><th scope="col">Month</th><th scope="col">Submitted</th><th scope="col">Completed</th></tr></thead>
          <tbody>{trends.monthly.map((month) => <tr key={month.key}><th scope="row">{month.label}</th>
            <td>{displayCount(month.submitted)}</td><td>{displayCount(month.decided)}</td></tr>)}</tbody>
        </table></div>
        <p className="field-hint">Counts from one to four are shown as “Fewer than 5”.</p>
      </section>
      <section className="panel manage-detail-panel" aria-labelledby="management-step-title">
        <h2 id="management-step-title">Time in each step</h2>
        <p className="muted">Average calendar hours per step for completed cases.</p>
        <dl className="manage-status-list">{trends.steps.map((step) => <div key={step.key}><dt>{step.label}</dt>
          <dd>{step.averageHours === null ? step.cases === 0 ? "No completed cases" : "Fewer than 5 cases" :
            `${step.averageHours} h · ${step.cases} cases`}</dd></div>)}</dl>
        <details className="metric-note"><summary>How time is measured</summary>
          <p>Averages include evenings and weekends and appear once five completed cases reach a step. Repeated visits to the same step are added together.</p>
        </details>
      </section>
    </div>
    <section className="panel manage-detail-panel manage-reasons" aria-labelledby="management-reasons-title">
      <h2 id="management-reasons-title">Why clarification was requested</h2>
      {item.clarifiedCases > 0 && <p className="muted">Cases by reason. A case may appear under several reasons.</p>}
      {item.clarifiedCases ? <dl className="manage-status-list">{reasons.map((reason) => <div key={reason.code}>
        <dt>{reason.label}</dt><dd>{displayCount(reason.cases)}</dd></div>)}</dl> :
        <p className="field-hint">No cases have needed clarification.</p>}
      {item.clarifiedCases > 0 && <p className="field-hint">Counts from one to four are shown as “Fewer than 5”.</p>}
    </section>
  </Shell>;
}
