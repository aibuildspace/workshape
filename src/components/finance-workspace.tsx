"use client";

import Link from "next/link";
import { withDepartmentContext, type DepartmentSearch } from "@/lib/department-navigation";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { financeMutation, type FinanceOperation } from "../../app/finance/actions";
import type { financeDetail } from "@/lib/finance";

type Detail = ReturnType<typeof financeDetail>;
type View = "actuals" | "budgets" | "forecasts" | "spend" | "close";

function amount(cents: number) { return (cents / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function day(value: string) { return new Date(value).toLocaleDateString(); }

function FinanceForm({ domainId, operation, children, label, file }: {
  domainId: string; operation: FinanceOperation; children: React.ReactNode; label: string; file?: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const raw = new FormData(form);
    const data: Record<string, string> = {};
    for (const [key, value] of raw.entries()) if (typeof value === "string") data[key] = value;
    if (file) {
      const upload = raw.get("file");
      if (!(upload instanceof File) || !upload.name.toLowerCase().endsWith(".csv") || upload.size > 2_000_000 || !upload.size) {
        setError("Choose a CSV file under 2 MB."); return;
      }
      data.filename = upload.name;
      data.text = await upload.text();
    }
    setError(""); setSuccess("");
    startTransition(async () => {
      const result = await financeMutation(domainId, operation, data);
      if (result.error) { setError(result.error); return; }
      setSuccess(result.success || "Saved.");
      form.reset();
      router.refresh();
    });
  }
  return <form className="finance-form" onSubmit={submit}>
    {children}
    <button className="button button-primary" type="submit" disabled={pending}>{pending ? "Saving…" : label}</button>
    {error && <p className="form-error" role="alert">{error}</p>}
    {success && <p className="notice" role="status">{success}</p>}
  </form>;
}

function CsvHelp({ columns }: { columns: string }) {
  return <p className="field-hint">CSV columns: <code>{columns}</code>. Amounts have up to two decimal places and use one currency consistently.</p>;
}

export function FinanceWorkspace({ detail, view, departmentContext }: {
  detail: Detail; view: View; departmentContext: DepartmentSearch;
}) {
  const domainId = detail.domain.id;
  const base = `/finance/${domainId}`;
  const tabs: { key: View; label: string }[] = [
    { key: "actuals", label: "Budget vs actuals" }, { key: "budgets", label: "Budget planner" },
    { key: "forecasts", label: "Reforecast" }, { key: "spend", label: "Spend requests" },
    { key: "close", label: "Month-end review" },
  ];
  return <div className="finance-workspace">
    <nav className="finance-tabs" aria-label="Finance tools">{tabs.map((tab) => <Link key={tab.key}
      href={withDepartmentContext(`${base}?view=${tab.key}`, departmentContext)} aria-current={view === tab.key ? "page" : undefined}>{tab.label}</Link>)}</nav>
    {view === "actuals" && <>
      <div className="finance-title-row"><div><h2>Budget vs actuals</h2><p className="muted">Net debit less credit by account and cost centre. A positive variance means actuals exceed the budget amount.</p></div>
        <form method="get" action={base} className="finance-period"><input type="hidden" name="view" value="actuals" />
          {Object.entries(departmentContext).map(([name, value]) =>
            typeof value === "string" && value && <input key={name} type="hidden" name={name} value={value} />)}
          <label>Period<input type="month" name="period" defaultValue={detail.period} /></label><button className="button button-secondary">Show</button></form></div>
      <section className="panel content-panel"><h3>{detail.period} comparison</h3>
        {!detail.budgetId && <p className="notice">Approve a budget version to compare actuals.</p>}
        {detail.comparison.length ? <div className="case-table-scroll"><table className="case-table finance-table"><thead><tr>
          <th>Account</th><th>Cost centre</th><th>Actual</th><th>Budget</th><th>Variance</th><th>Forecast</th>
        </tr></thead><tbody>{detail.comparison.map((line) => <tr key={`${line.account}:${line.costCenter}`}>
          <th scope="row">{line.account}</th><td>{line.costCenter}</td><td>{amount(line.actual)}</td>
          <td>{detail.budgetId ? amount(line.budget) : "—"}</td><td>{detail.budgetId ? amount(line.variance) : "—"}</td>
          <td>{detail.forecastId ? amount(line.forecast) : "—"}</td></tr>)}</tbody></table></div>
          : <p className="muted">No ledger or plan lines for this period. Import a ledger file and approve a budget to begin.</p>}
      </section>
      {detail.canManage && <section className="panel content-panel"><h3>Import general ledger</h3>
        <p className="muted">Read-only import. Every journal must balance within its period; importing a file twice is blocked.</p>
        <FinanceForm domainId={domainId} operation="import" label="Import ledger CSV" file>
          <label>Ledger CSV<input type="file" name="file" accept=".csv,text/csv" required /></label>
          <CsvHelp columns="journal,period,account,cost_center,description,debit,credit" />
        </FinanceForm></section>}
      <section className="panel content-panel"><h3>Recent imports</h3>{detail.imports.length ? <ul className="module-resource-list">
        {detail.imports.map((item) => <li key={item.id}><strong>{item.filename}</strong><small>{item.rowCount} lines · {item.importedBy} · {day(item.importedAt)}</small></li>)}</ul>
        : <p className="muted">No ledger imports yet.</p>}</section>
    </>}
    {(view === "budgets" || view === "forecasts") && <>
      <div className="finance-title-row"><div><h2>{view === "budgets" ? "Budget planner" : "Reforecast"}</h2>
        <p className="muted">Each CSV creates a draft version. Approval preserves it as a separate plan for later comparison.</p></div></div>
      <section className="panel content-panel"><h3>Create {view === "budgets" ? "budget" : "forecast"} draft</h3>
        {view === "forecasts" && !detail.budgetId && <p className="notice">Approve a budget before creating a forecast.</p>}
        <FinanceForm domainId={domainId} operation="version" label="Create draft" file>
          <input type="hidden" name="kind" value={view === "budgets" ? "budget" : "forecast"} />
          <label>Version name<input name="label" required minLength={2} maxLength={100} placeholder="e.g. FY27 plan v1" /></label>
          <label>Plan CSV<input type="file" name="file" accept=".csv,text/csv" required /></label>
          <CsvHelp columns="period,account,cost_center,amount" />
        </FinanceForm></section>
      <section className="panel content-panel"><h3>{view === "budgets" ? "Budget" : "Forecast"} versions</h3>
        {detail.versions.filter((item) => item.kind === (view === "budgets" ? "budget" : "forecast")).length ?
          <ul className="finance-records">{detail.versions.filter((item) => item.kind === (view === "budgets" ? "budget" : "forecast"))
            .map((item) => <li key={item.id}><div><strong>{item.label}</strong><small>{item.lineCount} lines · {item.createdBy} · {day(item.createdAt)}</small>
              {item.basedOn && <small>Based on approved budget {detail.versions.find((version) => version.id === item.basedOn)?.label || item.basedOn}</small>}</div>
              <span className="status">{item.status === "draft" && item.submittedAt ? "Submitted" : item.status}</span>
              <Link className="text-link" href={withDepartmentContext(`${base}?view=${view}&version=${item.id}&period=${detail.period}`, departmentContext)}>Compare</Link>
              {item.status === "draft" && !item.submittedAt && (item.createdById === detail.actorId || detail.canManage) &&
                <FinanceForm domainId={domainId} operation="submit-version" label="Submit for approval"><input type="hidden" name="id" value={item.id} /></FinanceForm>}
              {detail.canManage && item.status === "draft" && item.submittedAt &&
                <FinanceForm domainId={domainId} operation="approve-version" label="Approve version"><input type="hidden" name="id" value={item.id} /></FinanceForm>}
            </li>)}</ul> : <p className="muted">No versions yet.</p>}</section>
      {detail.selectedVersion?.kind === (view === "budgets" ? "budget" : "forecast") && <section className="panel content-panel">
        <div className="finance-title-row"><div><h3>{detail.selectedVersion.label} compared with approved plan</h3>
          <p className="muted">Difference is selected version less the current approved version for this period.</p></div>
          <form method="get" action={base} className="finance-period"><input type="hidden" name="view" value={view} />
            <input type="hidden" name="version" value={detail.selectedVersion.id} />
            <label>Period<input type="month" name="period" defaultValue={detail.period} /></label><button className="button button-secondary">Show</button></form></div>
        {detail.planComparison.length ? <div className="case-table-scroll"><table className="case-table finance-table"><thead><tr>
          <th>Account</th><th>Cost centre</th><th>Selected</th><th>Approved</th><th>Difference</th>
        </tr></thead><tbody>{detail.planComparison.map((line) => <tr key={`${line.account}:${line.costCenter}`}>
          <th scope="row">{line.account}</th><td>{line.costCenter}</td><td>{amount(line.proposed)}</td>
          <td>{amount(line.approved)}</td><td>{amount(line.difference)}</td></tr>)}</tbody></table></div>
          : <p className="muted">No plan lines in this period.</p>}
      </section>}
    </>}
    {view === "spend" && <>
      <div className="finance-title-row"><div><h2>Spend requests</h2><p className="muted">Check remaining budget, approve planned spend, then match the approved request to its ledger journal. Approval itself does not post to the ledger.</p></div></div>
      <section className="panel content-panel"><h3>New request</h3><FinanceForm domainId={domainId} operation="spend" label="Submit for review">
        <label>Title<input name="title" required minLength={2} maxLength={120} /></label>
        <div className="finance-fields"><label>Period<input type="month" name="period" defaultValue={detail.period} required /></label>
          <label>Account<input name="account" required maxLength={80} /></label><label>Cost centre<input name="costCenter" required maxLength={80} /></label>
          <label>Amount<input name="amount" inputMode="decimal" required placeholder="0.00" /></label></div>
        <label>Reason<textarea name="reason" required minLength={4} maxLength={2000} /></label>
      </FinanceForm></section>
      <section className="panel content-panel"><h3>Requests</h3>{detail.spends.length ? <ul className="finance-records">
        {detail.spends.map((item) => <li key={item.id}><div><strong>{item.title}</strong>
          <small>{item.period} · {item.account} / {item.costCenter} · {amount(item.amount)} · {item.requestedBy}</small>
          {item.status === "pending" && <small>Remaining approved budget: {item.available === null ? "No matching budget line" : amount(item.available)}</small>}
          {item.postedJournal && <small>Matched ledger journal: {item.postedJournal}</small>}
          <p>{item.reason}</p>{item.decisionNote && <p><strong>Decision:</strong> {item.decisionNote}</p>}</div>
          <span className="status">{item.status}</span>
          {detail.canManage && item.status === "pending" && <FinanceForm domainId={domainId} operation="decide-spend" label="Record decision">
            <input type="hidden" name="id" value={item.id} /><label>Decision<select name="decision"><option value="approved">Approve</option><option value="declined">Decline</option></select></label>
            <label>Reason<textarea name="note" required minLength={4} maxLength={2000} /></label>
          </FinanceForm>}
          {detail.canManage && item.status === "approved" && !item.postedJournal &&
            <FinanceForm domainId={domainId} operation="reconcile-spend" label="Match ledger journal">
              <input type="hidden" name="id" value={item.id} />
              <label>Journal reference<input name="journal" required maxLength={80} /></label>
            </FinanceForm>}</li>)}</ul> : <p className="muted">No spend requests yet.</p>}</section>
    </>}
    {view === "close" && <>
      <div className="finance-title-row"><div><h2>Month-end review</h2><p className="muted">Capture explanations, resolve exceptions, then sign off the period with a recorded note.</p></div></div>
      <section className="panel content-panel"><h3>Explain a variance</h3><FinanceForm domainId={domainId} operation="variance" label="Save explanation">
        <div className="finance-fields"><label>Period<input type="month" name="period" defaultValue={detail.period} required /></label>
          <label>Account<input name="account" required maxLength={80} /></label><label>Cost centre<input name="costCenter" required maxLength={80} /></label></div>
        <label>Explanation<textarea name="note" required minLength={4} maxLength={2000} /></label>
      </FinanceForm></section>
      <section className="panel content-panel"><h3>Variance review</h3>{detail.variances.length ? <ul className="finance-records">
        {detail.variances.map((item) => <li key={item.id}><div><strong>{item.period} · {item.account} / {item.costCenter}</strong>
          <small>{item.createdBy} · {day(item.createdAt)} · Assigned to {item.assigneeName || "nobody"}</small>
          <p>{item.note}</p>{item.resolutionNote && <p><strong>Resolution evidence:</strong> {item.resolutionNote}</p>}</div>
          <span className="status">{item.status}</span>
          {detail.canManage && item.status === "open" && <FinanceForm domainId={domainId} operation="assign-variance" label="Assign exception">
            <input type="hidden" name="id" value={item.id} />
            <label>Assignee<select name="assigneeId" defaultValue={item.assigneeId || ""} required>
              <option value="" disabled>Choose a member</option>
              {detail.members.map((member) => <option key={member.id} value={member.id}>{member.name}</option>)}
            </select></label></FinanceForm>}
          {item.status === "open" && (detail.canManage || item.assigneeId === detail.actorId) &&
            <FinanceForm domainId={domainId} operation="resolve-variance" label="Resolve with evidence">
              <input type="hidden" name="id" value={item.id} />
              <label>Resolution evidence<textarea name="evidence" required minLength={4} maxLength={2000} /></label>
            </FinanceForm>}</li>)}</ul> : <p className="muted">No variance explanations yet.</p>}</section>
      {detail.canManage && <section className="panel content-panel"><h3>Sign off a period</h3>
        <p className="muted">Requires ledger entries, an approved budget for this period, resolved variances, decided requests, and matched approved spend.</p>
        <FinanceForm domainId={domainId} operation="close" label="Sign off month">
          <label>Period<input type="month" name="period" defaultValue={detail.period} required /></label>
          <label>Sign-off note<textarea name="note" required minLength={4} maxLength={2000} /></label>
        </FinanceForm></section>}
      <section className="panel content-panel"><h3>Signed periods</h3>{detail.closes.length ? <ul className="module-resource-list">
        {detail.closes.map((item) => <li key={item.id}><strong>{item.period}</strong><small>{item.signedBy} · {day(item.signedAt)}</small><p>{item.note}</p></li>)}</ul>
        : <p className="muted">No periods signed off yet.</p>}</section>
    </>}
    {detail.events.length > 0 && <details className="panel content-panel finance-history"><summary>Activity history</summary>
      <ol>{detail.events.map((item, index) => <li key={index}><strong>{item.action}</strong> {item.entityKind} · {item.actorName} · {day(item.createdAt)}
        {item.note && <p>{item.note}</p>}</li>)}</ol></details>}
  </div>;
}
