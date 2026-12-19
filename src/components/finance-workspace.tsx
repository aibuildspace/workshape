"use client";

import { RecordRow } from "@/components/record-row";
import Link from "next/link";
import Form from "next/form";
import { departmentSettingsHref } from "@/lib/department-navigation";
import { withToolContext, type ToolContext } from "@/lib/tool-navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { financeMutation, type FinanceOperation } from "../../app/finance/actions";
import type { financeDetail } from "@/lib/finance";
import { financeExampleCsv, financeUploadDefinition, ledgerHeaders, planHeaders, type FinanceUploadKind } from "@/lib/finance-file-template";
import { withWorkOrigin, type WorkOrigin } from "@/lib/work-navigation";
import { formatLedgerAmount as amount, ledgerComparisons, type LedgerPostings, type LedgerPostingScope } from "@/lib/finance-ledger-types";
import { explainHref, FinanceLedgerAnalysis } from "./finance-ledger-analysis";
import { MenuDisclosure } from "./menu-disclosure";

type Detail = ReturnType<typeof financeDetail>;

const financeViews = {
  actuals: { label: "Budget vs actuals", description: "Net debit less credit by account and cost centre. A positive variance means actuals exceed the budget amount." },
  budgets: { label: "Budget planner", description: "Create and approve budget versions for comparison." },
  forecasts: { label: "Reforecast", description: "Create and approve forecasts against the approved budget." },
  spend: { label: "Spend requests", description: "Review planned spend against the remaining budget and match approved requests to ledger journals." },
  reports: { label: "Financial reports", description: "Review balances and statements from posted journals." },
  close: { label: "Month-end review", description: "Capture explanations, resolve exceptions, and sign off the month." },
};
type View = keyof typeof financeViews;

function day(value: string) { return new Date(value).toLocaleDateString("en-AU", { timeZone: "Australia/Sydney" }); }

function FinanceForm({ domainId, operation, children, label, upload, blocked, onReset }: {
  domainId: string; children: React.ReactNode; label: string; blocked?: boolean; onReset?: () => void;
} & ({ operation: FinanceOperation; upload?: never } | { operation?: never; upload: FinanceUploadKind })) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => { if (blocked) setError(""); }, [blocked]);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (blocked) return;
    const form = event.currentTarget;
    const raw = new FormData(form);
    const data: Record<string, string> = {};
    for (const [key, value] of raw.entries()) if (typeof value === "string") data[key] = value;
    setError(""); setSuccess("");
    startTransition(async () => {
      try {
        const result = upload ? await fetch(`/api/finance/${domainId}/upload/${upload}`, { method: "POST", body: raw })
          .then(async (response) => {
            const result = await response.json().catch(() => null) as { success?: string; error?: string } | null;
            return response.ok && result ? result : { error: result?.error || "The upload could not be saved. Try again." };
          }) : await financeMutation(domainId, operation, data);
        if (result.error) {
          setError(result.error);
          if (operation === "close") router.refresh();
          return;
        }
        setSuccess(result.success || "Saved.");
        form.reset();
        onReset?.();
        router.refresh();
      } catch {
        setError("The request could not be completed. Try again.");
      }
    });
  }
  return <form className="finance-form" onSubmit={submit}>
    {children}
    <button className="button button-primary" type="submit" disabled={pending || blocked}>{pending ? "Saving…" : label}</button>
    {error && <p className="form-error" ref={errorRef} tabIndex={-1} role="alert">{error}</p>}
    {success && <p className="notice" role="status">{success}</p>}
  </form>;
}

function FinanceFileField({ title, kind, period }: { title: string; kind: FinanceUploadKind; period: string }) {
  const helpId = useId();
  const columns = (kind === "ledger" ? ledgerHeaders : planHeaders).join(",");
  return <>
    <label>{title}<input type="file" name="file" accept={financeUploadDefinition(kind).extensions.map((extension) => `.${extension}`).join(",")} required aria-describedby={helpId} /></label>
    <p className="field-hint" id={helpId}>Upload CSV, TSV, or Excel up to 2 MB. Use <code>{columns}</code> in the first row.
      For Excel, use values in one worksheet with these headers. Use one currency and up to two decimal places.</p>
    <p className="field-hint"><a className="text-link" href={`data:text/csv;charset=utf-8,${encodeURIComponent(financeExampleCsv(kind, period))}`}
      download={`daywide-${kind}-example-${period}.csv`}>Download example CSV</a>. Replace the example rows with your own records before uploading.</p>
  </>;
}

type ReviewFields = { account: string; costCenter: string; journal: string };

function ExplainVariance({ detail, initial }: { detail: Detail; initial?: ReviewFields }) {
  const empty = { account: "", costCenter: "", journal: "" };
  const [fields, setFields] = useState(initial ?? empty);
  const { account, costCenter, journal } = fields;
  const accountRows = detail.comparison.filter(row => row.account === account.trim());
  const match = accountRows.find(row => row.costCenter === costCenter.trim());
  const unmatched = account.trim() && costCenter.trim() && !match;
  const centres = accountRows.length ? accountRows : detail.comparison;
  return <section id="explain-variance" tabIndex={-1} className="panel content-panel">
    <h3>Explain a variance · {detail.period}</h3>
    <FinanceForm domainId={detail.domain.id} operation="variance" label="Save explanation" onReset={() => setFields(empty)}>
      <input type="hidden" name="period" value={detail.period} />
      <div className="finance-fields">
        <label>Account<input name="account" list="review-accounts" required maxLength={80} value={account}
          onChange={e => setFields({ ...fields, account: e.target.value })} /></label>
        <datalist id="review-accounts">{[...new Set(detail.comparison.map(row => row.account))].map(value =>
          <option key={value} value={value} />)}</datalist>
        <label>Cost centre<input name="costCenter" list="review-centres" required maxLength={80} value={costCenter}
          onChange={e => setFields({ ...fields, costCenter: e.target.value })} /></label>
        <datalist id="review-centres">{[...new Set(centres.map(row => row.costCenter))].map(value =>
          <option key={value} value={value} />)}</datalist>
        <label>Journal reference (optional)<input name="journal" maxLength={80} value={journal}
          onChange={e => setFields({ ...fields, journal: e.target.value })} /></label>
      </div>
      {match && <p className="field-hint">Actual {amount(match.actual)} · Budget {amount(match.budget)} · Variance {amount(match.variance)}</p>}
      {unmatched && <div className="notice" role="status">No matching account and cost centre for {detail.period}. Check both entries.
        <label className="finance-confirm"><input key={JSON.stringify([account, costCenter])} type="checkbox" required
          name="confirmUnmatched" value="yes" /> Save this unmatched combination anyway</label></div>}
      <label>Explanation<textarea name="note" required minLength={4} maxLength={2000} /></label>
    </FinanceForm>
  </section>;
}

export function FinanceWorkspace({ initialReview, detail, reportPanel, view, navigation, workOrigin, initialPostings, canOpenPayroll, aiAvailable, canConfigureAi }: {
  initialReview?: ReviewFields; detail: Detail; reportPanel?: React.ReactNode; view: View; navigation: ToolContext;
  aiAvailable: boolean; canConfigureAi: boolean;
  workOrigin?: WorkOrigin; canOpenPayroll: boolean;
  initialPostings?: { scope: LedgerPostingScope; reportHref?: string; result: LedgerPostings };
}) {
  const domainId = detail.domain.id;
  const base = `/finance/${domainId}`;
  const { period } = detail;
  const planKind = view === "budgets" ? "budget" : view === "forecasts" ? "forecast" : undefined;
  const selectedVersion = planKind && detail.selectedVersion?.kind === planKind ? detail.selectedVersion : undefined;
  const approvedPlanId = planKind === "budget" ? detail.budgetId : detail.forecastId;
  const approvedPlan = detail.versions.find(({ id }) => id === approvedPlanId);
  const versionLabels = new Map(detail.versions.map(({ id, label }) => [id, label]));
  const hasApprovedPlanLines = planKind === "budget" ? detail.hasBudgetLines : detail.hasForecastLines;
  const signed = detail.closes.find((item) => item.period === period);
  const financeHref = (tab: string, month = period, versionId?: string) => {
    const query = new URLSearchParams({ view: tab, period: month });
    if (versionId) query.set("version", versionId);
    return withWorkOrigin(withToolContext(`${base}?${query}${versionId ? "#finance-plan-comparison" : ""}`, navigation), workOrigin);
  };
  const postingsHref = (month: string, account: string, costCenter: string, journal?: string) => {
    const query = new URLSearchParams({ view: "actuals", period: month, postings: "1" });
    if (journal) query.set("journal", journal);
    else { query.set("account", account); query.set("costCenter", costCenter); }
    return withWorkOrigin(withToolContext(`${base}?${query}#finance-ledger-postings`, navigation), workOrigin);
  };
  const blockers = [];
  if (!detail.hasActualLines) blockers.push({ text: "Import ledger entries", href: financeHref("actuals") + "#finance-ledger-import" });
  if (!detail.hasBudgetLines) blockers.push({ text: "Approve a budget with lines for this month", href: financeHref("budgets") });
  const counts = detail.outstanding;
  if (counts?.open) blockers.push({ text: `Resolve open variances (${counts.open})`, href: "#variance-" + detail.variances.find(v => v.status === "open")?.id });
  if (counts?.pending) blockers.push({ text: `Decide spend requests (${counts.pending})`, href: financeHref("spend") + "#finance-requests" });
  if (counts?.unmatched) blockers.push({ text: `Match approved spend (${counts.unmatched})`, href: financeHref("spend") + "#finance-requests" });
  const toolLinks = <>{Object.entries(financeViews).filter(([tab]) => tab !== "reports" || detail.reportsInstalled).map(([tab, { label }]) => <Link key={tab}
    href={financeHref(tab, period, tab === view ? selectedVersion?.id : undefined)} aria-current={view === tab ? "page" : undefined}>{label}</Link>)}
    {canOpenPayroll && <Link href={withWorkOrigin(withToolContext(`${base}/payroll`, navigation), workOrigin)}>Payroll payments</Link>}</>;
  return <div className="finance-workspace">
    <nav className="finance-tabs" aria-label="Finance tools">{toolLinks}</nav>
    <MenuDisclosure className="finance-tool-switcher" key={view}>
      <summary>Switch Finance tool</summary>
      <nav aria-label="Finance tools">{toolLinks}</nav>
    </MenuDisclosure>
    <div className="finance-title-row">
      <div><h2>{financeViews[view].label}</h2><p className="muted">{financeViews[view].description}</p>
        {detail.payrollCurrency && <p className="field-hint">Payroll journals use {detail.payrollCurrency}. Use the same currency for imports and plans.</p>}</div>
      {view !== "reports" && <Form action={base} className="finance-period" aria-label="Reporting period">
        <input type="hidden" name="view" value={view} />
        {selectedVersion && <input type="hidden" name="version" value={selectedVersion.id} />}
        {Object.entries({ ...navigation, ...workOrigin }).map(([name, value]) =>
          typeof value === "string" && value && <input key={name} type="hidden" name={name} value={value} />)}
        <label>Period<input key={period} type="month" name="period" defaultValue={period} required
          min="0001-01" max="9999-12" placeholder="YYYY-MM" pattern="[0-9]{4}-(0[1-9]|1[0-2])" /></label>
        <button className="button button-secondary">Show period</button>
      </Form>}
    </div>
    {view==="reports" && reportPanel}
    {view === "actuals" && <div className="finance-ledger-route">
      {detail.reportsInstalled ? <Link className="text-link" href={financeHref("reports") + "&report=ledger"}>
        Open general ledger balances
      </Link> : detail.canManage ? <span>For general ledger balances, select <b>Add missing tools</b> under <Link
        className="text-link" href={departmentSettingsHref(domainId, "tools") + "#tool-finance-suite"}>Finance tools</Link>.</span> :
        <span>Ask a department admin to enable Financial reports for general ledger balances.</span>}
      {detail.hasActualLines && <Link className="text-link" href={withWorkOrigin(withToolContext(
        `${base}?view=actuals&period=${period}&postings=1#finance-ledger-postings`, navigation), workOrigin)}>View ledger postings</Link>}
    </div>}
    {view!=="reports" && signed && <p className="notice">{period} signed off by {signed.signedBy} on {day(signed.signedAt)}.</p>}
    {view === "actuals" && <>
      {!signed && (!detail.hasActualLines || !detail.hasBudgetLines) && <section className="panel content-panel finance-setup" aria-labelledby="finance-setup-title">
        <h3 id="finance-setup-title">Set up the {period} comparison</h3>
        <p>Bring in actuals and an approved budget before reviewing budget variances.</p>
        <ol>
          <li>{detail.hasActualLines ? "Ledger entries are ready for this period." : detail.canManage ?
            <a className="text-link" href="#finance-ledger-import">Import ledger entries for {period}</a> :
            "Ask a department admin to import ledger entries for this period."}</li>
          <li>{detail.hasBudgetLines ? "An approved budget is ready for this period." : <>
            <Link className="text-link" href={financeHref("budgets")}>Open Budget planner</Link>
            {detail.canManage ? ` to prepare and approve a budget with lines for ${period}.` :
              ` to prepare a budget with lines for ${period}, then ask a department admin to approve it.`}</>}</li>
          <li>Review the comparison, then open postings to check any differences.</li>
        </ol>
      </section>}
      {(detail.hasActualLines || signed) && <section className="panel content-panel"><h3>{period} comparison</h3>
        {signed && !detail.hasBudgetLines && <p className="notice">This signed period has no recorded budget lines.</p>}
        {detail.hasActualLines && detail.comparison.length ? <div className="case-table-scroll finance-comparison-region" role="region" aria-label="Budget and actuals comparison" tabIndex={0}><table className="case-table finance-table finance-comparison"><thead><tr>
          <th>Account</th><th>Cost centre</th><th>Actual</th><th>Budget</th><th>Variance</th><th>Forecast</th><th>Review</th>
        </tr></thead><tbody>{detail.comparison.map((line) => <RecordRow key={JSON.stringify([line.account, line.costCenter])}>
          <th scope="row">{line.account}</th><td data-label="Cost centre">{line.costCenter}</td><td data-label="Actual">{amount(line.actual)}</td>
          <td data-label="Budget">{amount(line.budget)}</td><td data-label="Variance">{amount(line.variance)}</td><td data-label="Forecast">{amount(line.forecast)}</td>
          <td><div className="finance-analysis-actions">
            <Link data-row-action className="text-link" prefetch={false} href={postingsHref(period, line.account, line.costCenter)}>View postings</Link>
            {!signed && <Link className="text-link" prefetch={false}
              href={explainHref(financeHref("close"), line.account, line.costCenter)}>Explain variance</Link>}
          </div></td></RecordRow>)}</tbody></table></div>
          : <p className="muted">No ledger entries for {period}. Choose another reporting period or {detail.canManage ? "import a ledger file" : "ask a department admin to import a ledger file"} to see actuals.</p>}
      </section>}
      {(detail.hasActualLines || initialPostings) && <FinanceLedgerAnalysis key={JSON.stringify([domainId, period, initialPostings?.scope])} domainId={domainId} period={period}
        aiAvailable={aiAvailable} canConfigureAi={canConfigureAi}
        canDraft={!signed} reviewHref={financeHref("close")} initialPostings={initialPostings}
        accounts={[...new Set(detail.comparison.map(({ account }) => account))].sort()}
        costCentres={[...new Set(detail.comparison.map(({ costCenter }) => costCenter))].sort()} />}
      {detail.canManage && <section id="finance-ledger-import" tabIndex={-1} className="panel content-panel"><h3>Import general ledger</h3>
        <p className="muted">Read-only import. Every journal must balance within its period; importing a file twice is blocked.</p>
        <FinanceForm domainId={domainId} upload="ledger" label="Import ledger file">
          <FinanceFileField title="Ledger file" kind="ledger" period={period} />
        </FinanceForm></section>}
      <section className="panel content-panel"><h3>Recent imports</h3>{detail.imports.length ? <ul className="module-resource-list">
        {detail.imports.map((item) => <li key={item.id}><strong>{item.filename}</strong><small>{item.rowCount} lines · {item.importedBy} · {day(item.importedAt)}</small></li>)}</ul>
        : <p className="muted">No ledger imports yet.</p>}</section>
    </>}
    {planKind && <>
      <section className="panel content-panel"><h3>Create {planKind} draft</h3>
        {planKind === "forecast" && !detail.versions.some(({ kind, status }) => kind === "budget" && status === "approved") &&
          <p className="notice">Approve a budget before creating a forecast.</p>}
        <FinanceForm domainId={domainId} upload={planKind} label="Create draft">
          <label>Version name<input name="label" required minLength={2} maxLength={100} placeholder="e.g. FY27 plan v1" /></label>
          <FinanceFileField title="Plan file" kind={planKind} period={period} />
        </FinanceForm></section>
      <section className="panel content-panel"><h3>{view === "budgets" ? "Budget" : "Forecast"} versions</h3>
        {detail.versions.some((item) => item.kind === planKind) ?
          <ul className="finance-records">{detail.versions.filter((item) => item.kind === planKind)
            .map((item) => <li key={item.id}><div><strong>{item.label}</strong><small>{item.lineCount} lines · {item.createdBy} · {day(item.createdAt)}</small>
              {item.basedOn && <small>Based on approved budget {detail.versions.find((version) => version.id === item.basedOn)?.label || item.basedOn}</small>}</div>
              <span className="status">{item.status === "draft" && item.submittedAt ? "Submitted" : item.status}</span>
              <Link className="text-link" href={financeHref(view, period, item.id)} aria-label={`Compare ${item.label}`}
                aria-current={selectedVersion?.id === item.id ? "location" : undefined}>Compare</Link>
              {item.status === "draft" && !item.submittedAt && (item.createdById === detail.actorId || detail.canManage) &&
                <FinanceForm domainId={domainId} operation="submit-version" label="Submit for approval"><input type="hidden" name="id" value={item.id} /></FinanceForm>}
              {detail.canManage && item.status === "draft" && item.submittedAt &&
                <FinanceForm domainId={domainId} operation="approve-version" label="Approve version"><input type="hidden" name="id" value={item.id} /></FinanceForm>}
            </li>)}</ul> : <p className="muted">No versions yet.</p>}</section>
      {selectedVersion && <section id="finance-plan-comparison" tabIndex={-1} className="panel content-panel">
        <h3>{selectedVersion.label} comparison · {period}</h3>
        {hasApprovedPlanLines && approvedPlan ? <p className="muted">{signed ? "Signed plan" : "Approved plan"} · {approvedPlan.label}</p> :
          <p className="muted">{signed ? "This signed period has no recorded" : "This period has no approved"} {planKind} lines.</p>}
        {detail.hasSelectedLines ? <div className="case-table-scroll" role="region" aria-label="Plan version comparison" tabIndex={0}><table className="case-table finance-table"><thead><tr>
          <th>Account</th><th>Cost centre</th><th>Selected</th><th>Approved</th><th>Difference</th>
        </tr></thead><tbody>{detail.planComparison.map((line) => <tr key={`${line.account}:${line.costCenter}`}>
          <th scope="row">{line.account}</th><td>{line.costCenter}</td><td>{amount(line.proposed)}</td>
          <td>{hasApprovedPlanLines ? amount(line.approved) : "—"}</td><td>{hasApprovedPlanLines ? amount(line.difference) : "—"}</td></tr>)}</tbody></table></div>
          : <p className="muted">No lines in the selected version for this period.</p>}
      </section>}
    </>}
    {view === "spend" && <>
      {!signed && <section className="panel content-panel"><h3>New request · {period}</h3>
        <FinanceForm key={period} domainId={domainId} operation="spend" label="Submit for review">
          <input type="hidden" name="period" value={period} />
          <label>Title<input name="title" required minLength={2} maxLength={120} /></label>
          <div className="finance-fields"><label>Account<input name="account" required maxLength={80} /></label>
            <label>Cost centre<input name="costCenter" required maxLength={80} /></label>
            <label>Amount<input name="amount" inputMode="decimal" required placeholder="0.00" /></label></div>
          <label>Reason<textarea name="reason" required minLength={4} maxLength={2000} /></label>
        </FinanceForm></section>}
      <section id="finance-requests" className="panel content-panel"><h3>Requests · {period}</h3>{detail.spends.length ? <ul className="finance-records">
        {detail.spends.map((item) => <li key={item.id} id={`spend-${item.id}`} tabIndex={-1}><div><strong>{item.title}</strong>
          <small>{item.period} · {item.account} / {item.costCenter} · {amount(item.amount)} · {item.requestedBy}</small>
          {item.status === "pending" && <small>Remaining approved budget: {item.available === null ? "No matching budget line" : amount(item.available)}</small>}
          {item.postedJournal && <small>Matched ledger journal: {item.postedJournal}</small>}
          <p>{item.reason}</p>{item.decisionNote && <p><strong>Decision:</strong> {item.decisionNote}</p>}</div>
          <span className="status">{item.status}</span>
          {detail.canManage && item.status === "pending" && <FinanceForm domainId={domainId} operation="decide-spend" label="Record decision">
            <input type="hidden" name="id" value={item.id} /><label>Decision<select name="decision" defaultValue="" required>
              <option value="" disabled>Choose a decision</option><option value="approved">Approve</option><option value="declined">Decline</option>
            </select></label>
            <label>Reason<textarea name="note" required minLength={4} maxLength={2000} /></label>
          </FinanceForm>}
          {detail.canManage && item.status === "approved" && !item.postedJournal &&
            <FinanceForm domainId={domainId} operation="reconcile-spend" label="Match ledger journal">
              <input type="hidden" name="id" value={item.id} />
              <label>Journal reference<input name="journal" required maxLength={80} /></label>
            </FinanceForm>}</li>)}</ul> : <p className="muted">No spend requests for this period.</p>}</section>
    </>}
    {view === "close" && <>
      {!signed && <ExplainVariance key={JSON.stringify([domainId, period, initialReview])} detail={detail} initial={initialReview} />}
      <section className="panel content-panel"><h3>Variance review · {period}</h3>{detail.variances.length ? <ul className="finance-records">
        {detail.variances.map((item) => <li key={item.id} id={`variance-${item.id}`} tabIndex={-1}><div><strong>{item.period} · {item.account} / {item.costCenter}</strong>
          <small>{item.createdBy} · {day(item.createdAt)} · Assigned to {item.assigneeName || "nobody"}</small>
          <p>{item.note}</p>
          {item.journal && <Link className="text-link" prefetch={false}
            href={postingsHref(item.period, item.account, item.costCenter, item.journal)}>View journal {item.journal}</Link>}
          {!item.source && !item.journal && <Link className="text-link" prefetch={false}
            href={postingsHref(item.period, item.account, item.costCenter)}>View current postings</Link>}
          {item.source && <div className="finance-variance-source">
            <small>Figures at submission · {ledgerComparisons[item.source.comparison]} · {item.source.basisPeriod}
              {item.source.planVersionId && versionLabels.has(item.source.planVersionId) &&
                ` · ${versionLabels.get(item.source.planVersionId)}`}</small>
            <dl className="finance-variance-figures">
              <div><dt>Actual</dt><dd>{amount(item.source.actual)}</dd></div>
              <div><dt>Comparison</dt><dd>{amount(item.source.baseline)}</dd></div>
              <div><dt>Variance</dt><dd>{amount(item.source.variance)}</dd></div>
            </dl>
            <div className="finance-analysis-actions">
              <Link className="text-link" prefetch={false} href={postingsHref(item.period, item.account, item.costCenter)}>View current postings</Link>
              {item.source.comparison === "previous" && <Link className="text-link" prefetch={false}
                href={postingsHref(item.source.basisPeriod, item.account, item.costCenter)}>View {item.source.basisPeriod} postings</Link>}
            </div>
          </div>}
          {item.resolutionNote && <p><strong>Resolution evidence:</strong> {item.resolutionNote}</p>}</div>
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
            </FinanceForm>}</li>)}</ul> : <p className="muted">No variance explanations for this period.</p>}</section>
      {detail.canManage && !signed && <section className="panel content-panel"><h3>Sign off {period}</h3>
        <div role="status" className="finance-analysis-actions">
          {blockers.length ? <>Before sign-off
            {blockers.map(({ text, href }) => <Link key={text} className="text-link" href={href}>{text}</Link>)}
          </> : "Ready for sign-off"}
        </div>
        <FinanceForm key={period} domainId={domainId} operation="close" label="Sign off month" blocked={blockers.length > 0}>
          <input type="hidden" name="period" value={period} />
          <label>Sign-off note<textarea name="note" required minLength={4} maxLength={2000} /></label>
        </FinanceForm></section>}
      <section className="panel content-panel"><h3>Signed periods</h3>{detail.closes.length ? <ul className="module-resource-list">
        {detail.closes.map((item) => <li key={item.id}><Link href={financeHref("close", item.period)} className="text-link"
          aria-current={item.period === period ? "location" : undefined}>{item.period}</Link>
          <small>{item.signedBy} · {day(item.signedAt)}</small><p>{item.note}</p></li>)}</ul>
        : <p className="muted">No periods signed off yet.</p>}</section>
    </>}
    {detail.events.length > 0 && <details className="panel content-panel finance-history"><summary>Activity history</summary>
      <ol>{detail.events.map((item, index) => <li key={index}><strong>{item.action}</strong> {item.entityKind} · {item.actorName} · {day(item.createdAt)}
        {item.note && <p>{item.note}</p>}</li>)}</ol></details>}
  </div>;
}
