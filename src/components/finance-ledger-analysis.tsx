"use client";

import Link from "next/link";
import { RecordRow } from "./record-row";
import { useEffect, useId, useRef, useState } from "react";
import { formatLedgerAmount as amount, ledgerComparisonKeys, ledgerComparisons,
  type LedgerAnalysis, type LedgerComparison, type LedgerPostings, type LedgerPostingScope } from "@/lib/finance-ledger-types";
import { FinanceVarianceDraft, type VarianceDraft } from "./finance-variance-draft";

const starters = [
  { comparison: "budget", label: "Budget variances", question: "Which budget variances in this scope should I review first?" },
  { comparison: "forecast", label: "Forecast differences", question: "Where do actuals differ most from the approved forecast?" },
  { comparison: "previous", label: "Month-to-month changes", question: "What changed most since the previous month in this scope?" },
] as const;

async function financeResponse<T>(response: Response, fallback: string): Promise<T> {
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? fallback);
  return data;
}

function scopeLabel(scope: LedgerPostingScope) {
  return [scope.start && scope.start !== scope.period ? scope.start + " to " + scope.period : scope.period, scope.account && `Account ${scope.account}`, scope.costCenter && `Cost centre ${scope.costCenter}`,
    scope.journal && `Journal ${scope.journal}`]
    .filter(Boolean).join(" · ");
}

export function explainHref(reviewHref: string, account: string, costCenter: string, journal?: string) {
  const params = new URLSearchParams({ account, costCenter });
  if (journal) params.set("journal", journal);
  return `${reviewHref}&${params}#explain-variance`;
}

export function FinanceLedgerAnalysis({ domainId, period, accounts, costCentres, reviewHref, canDraft, initialPostings, aiAvailable, canConfigureAi }: {
  domainId: string; period: string; accounts: string[]; costCentres: string[]; reviewHref: string; canDraft: boolean;
  aiAvailable: boolean; canConfigureAi: boolean;
  initialPostings?: { scope: LedgerPostingScope; reportHref?: string; result: LedgerPostings };
}) {
  const id = useId();
  const questionInput = useRef<HTMLTextAreaElement>(null);
  const analysisRequest = useRef<AbortController | null>(null);
  const postingsRequest = useRef<AbortController | null>(null);
  const journalParent = useRef<LedgerPostingScope | null>(null);
  const postingsHeading = useRef<HTMLHeadingElement>(null);
  const [comparison, setComparison] = useState<LedgerComparison>("budget");
  const [account, setAccount] = useState(initialPostings?.scope.account ?? "");
  const [costCenter, setCostCenter] = useState(initialPostings?.scope.costCenter ?? "");
  const [question, setQuestion] = useState("");
  const [analysis, setAnalysis] = useState<LedgerAnalysis | null>(null);
  const [analysisPending, setAnalysisPending] = useState(false);
  const [analysisError, setAnalysisError] = useState("");
  const [postingScope, setPostingScope] = useState<LedgerPostingScope | null>(initialPostings?.scope ?? null);
  const [postings, setPostings] = useState<LedgerPostings | null>(initialPostings?.result ?? null);
  const [postingsPending, setPostingsPending] = useState(false);
  const [postingsError, setPostingsError] = useState("");
  const [draft, setDraft] = useState<VarianceDraft | null>(null);
  const path = `/api/finance/${encodeURIComponent(domainId)}/ledger`;
  const scope = { period, account: account.trim() || undefined, costCenter: costCenter.trim() || undefined };

  useEffect(() => () => {
    analysisRequest.current?.abort();
    postingsRequest.current?.abort();
  }, []);
  useEffect(() => {
    if (postingScope) postingsHeading.current?.focus();
  }, [postingScope]);

  function clearAnalysis() {
    analysisRequest.current?.abort();
    setAnalysisPending(false);
    setAnalysisError("");
    setAnalysis(null);
  }

  function clearPostings() {
    postingsRequest.current?.abort();
    setPostingScope(null);
    setPostings(null);
    setPostingsPending(false);
    setPostingsError("");
  }

  async function ask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!aiAvailable || !question.trim() || analysisPending) return;
    clearAnalysis();
    const request = new AbortController();
    analysisRequest.current = request;
    setAnalysisPending(true);
    const fallback = "AI could not complete the ledger analysis. Try again or view the ledger postings.";
    try {
      const result = await financeResponse<LedgerAnalysis>(await fetch(path, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: request.signal,
        body: JSON.stringify({ ...scope, comparison, question }),
      }), fallback);
      if (!request.signal.aborted) setAnalysis(result);
    } catch (error) {
      if (!request.signal.aborted) setAnalysisError(error instanceof Error ? error.message : fallback);
    } finally {
      if (!request.signal.aborted) setAnalysisPending(false);
    }
  }

  async function viewPostings(selection: LedgerPostingScope, after?: number) {
    postingsRequest.current?.abort();
    const request = new AbortController();
    postingsRequest.current = request;
    if (after === undefined) {
      setPostingScope(selection);
      setPostings(null);
    }
    setPostingsPending(true);
    setPostingsError("");
    const query = new URLSearchParams({ period: selection.period });
    if (selection.start) query.set("start", selection.start);
    if (selection.account) query.set("account", selection.account);
    if (selection.costCenter) query.set("costCenter", selection.costCenter);
    if (selection.journal) query.set("journal", selection.journal);
    if (after !== undefined) query.set("after", String(after));
    const fallback = "The ledger postings could not be loaded. Try again.";
    try {
      const result = await financeResponse<LedgerPostings>(
        await fetch(`${path}?${query}`, { signal: request.signal }), fallback);
      if (!request.signal.aborted) {
        setPostings((previous) => !previous || after === undefined ? result : { next: result.next, rows: [...previous.rows, ...result.rows] });
      }
    } catch (error) {
      if (!request.signal.aborted) setPostingsError(error instanceof Error ? error.message : fallback);
    } finally {
      if (!request.signal.aborted) setPostingsPending(false);
    }
  }

  return <section className="panel content-panel finance-analysis" aria-labelledby={`${id}-title`}>
    <h3 id={`${id}-title`}>{aiAvailable ? "Ask Finance" : "Explore ledger postings"}</h3>
    <p className="muted">{aiAvailable ? `Compare ${period} actuals and open the postings behind an answer.` :
      `Filter ${period} ledger entries by account or cost centre and open the original postings.`}</p>
    <form className="finance-form finance-analysis-form" onSubmit={ask}>
      <div className="finance-fields">
        {aiAvailable && <label>Compare with<select value={comparison} onChange={(event) => {
          clearAnalysis(); setComparison(event.target.value as LedgerComparison);
        }}>{ledgerComparisonKeys.map((key) => <option key={key} value={key}>{ledgerComparisons[key]}</option>)}</select></label>}
        <label>Account<input list={`${id}-accounts`} value={account} maxLength={80} placeholder="All accounts" onChange={(event) => {
          clearAnalysis(); clearPostings(); setAccount(event.target.value);
        }} /></label>
        <label>Cost centre<input list={`${id}-centres`} value={costCenter} maxLength={80} placeholder="All cost centres" onChange={(event) => {
          clearAnalysis(); clearPostings(); setCostCenter(event.target.value);
        }} /></label>
        <datalist id={`${id}-accounts`}>{accounts.map((value) => <option key={value} value={value} />)}</datalist>
        <datalist id={`${id}-centres`}>{costCentres.map((value) => <option key={value} value={value} />)}</datalist>
      </div>
      {aiAvailable && <><label>Question<textarea ref={questionInput} value={question} maxLength={600}
        placeholder="Which differences should I look into?"
        aria-describedby={`${id}-privacy`} onChange={(event) => {
          clearAnalysis(); setQuestion(event.target.value);
        }} /></label>
      <div className="finance-analysis-actions" aria-label="Suggested questions">{starters.map((starter) =>
        <button key={starter.comparison} type="button" className="button button-secondary finance-starter" onClick={() => {
          clearAnalysis(); setComparison(starter.comparison); setQuestion(starter.question); questionInput.current?.focus();
        }}>{starter.label}</button>)}</div></>}
      <div className="finance-analysis-actions">
        {aiAvailable && <button className="button button-primary" type="submit" disabled={!question.trim() || analysisPending}>
          {analysisPending ? "Analyzing…" : "Ask Finance"}</button>}
        <button className="button button-secondary" type="button" onClick={() => void viewPostings(scope)}>
          View postings</button>
      </div>
      {aiAvailable && <p id={`${id}-privacy`} className="field-hint">Asking Finance sends your question and up to 20 account and cost centre totals to the configured AI provider.</p>}
    </form>
    {analysisPending && <p className="muted" role="status">Reviewing the ledger comparison…</p>}
    {analysisError && <p className="form-error" role="alert">{analysisError}</p>}
    {analysis && <section className="finance-analysis-result" aria-labelledby={`${id}-result`}>
      <h4 id={`${id}-result`}>{analysis.status === "needs_detail" ? "A detail to clarify" :
        analysis.status === "insufficient_evidence" ? "More evidence needed" : "Ledger analysis"}</h4>
      <p className="muted">{scopeLabel(analysis.scope)} · {ledgerComparisons[analysis.scope.comparison]}
        {analysis.basisPeriod && analysis.basisPeriod !== period ? ` · ${analysis.basisPeriod}` : ""}</p>
      <p className="finance-analysis-answer" role="status">{analysis.answer}</p>
      <p className="muted finance-analysis-coverage">AI reviewed {analysis.evaluatedCount} of {analysis.scopeCount} account and cost centre totals.
        {analysis.includedUnrecordedComparisons && " Some reviewed totals have no recorded comparison."}</p>
      {analysis.evidence.length > 0 && <div className="finance-evidence" aria-label="Cited ledger totals">
        {analysis.evidence.map((row) => {
          const canRefreshDraft = draft && !draft.savedId && draft.comparison === analysis.scope.comparison &&
            draft.row.account === row.account && draft.row.costCenter === row.costCenter &&
            draft.row.varianceDraft?.fingerprint !== row.varianceDraft?.fingerprint;
          return <article key={row.reference}>
            <h5>{row.reference} · {row.account} / {row.costCenter}</h5>
            <dl><div><dt>Actual</dt><dd>{amount(row.actual)}</dd></div>
              <div><dt>Comparison</dt><dd>{row.comparison === null ? "No comparison" : amount(row.comparison)}</dd></div>
              <div><dt>Variance</dt><dd>{amount(row.variance)}</dd></div></dl>
            <div className="finance-analysis-actions">
              <button type="button" className="text-link" onClick={() => void viewPostings({
                period, account: row.account, costCenter: row.costCenter,
              })}>View {row.reference} postings</button>
              {analysis.scope.comparison === "previous" && analysis.basisPeriod && row.comparison !== null &&
                <button type="button" className="text-link" onClick={() => void viewPostings({
                  period: analysis.basisPeriod!, account: row.account, costCenter: row.costCenter,
                })}>View {analysis.basisPeriod} postings</button>}
              {canDraft && row.varianceDraft && (!draft || canRefreshDraft) &&
                <button type="button" className="text-link" onClick={() => setDraft({
                  requestId: draft?.requestId ?? crypto.randomUUID(), comparison: analysis.scope.comparison,
                  basisPeriod: analysis.basisPeriod, row,
                })}>{canRefreshDraft ? "Use updated figures" : "Draft variance review"}</button>}
            </div>
          </article>;
        })}
      </div>}
      {analysis.traceId && <Link className="text-link" href={`/ai-activity?trace=${analysis.traceId}`}>AI activity</Link>}
    </section>}
    {draft && <FinanceVarianceDraft key={draft.requestId} domainId={domainId} period={period} draft={draft}
      reviewHref={reviewHref}
      onViewPostings={(selection) => void viewPostings(selection)} onSaved={(savedId) => setDraft((current) =>
        current?.requestId === draft.requestId ? { ...current, savedId } : current)}
      onClose={() => { setDraft(null); questionInput.current?.focus(); }} />}
    {!aiAvailable && canConfigureAi && <p className="field-hint">
      <Link className="text-link" href="/admin#admin-ai-title">Enable AI analysis in Administration</Link>
    </p>}
    {postingScope && <section className="finance-analysis-result" aria-labelledby="finance-ledger-postings">
      <h4 ref={postingsHeading} id="finance-ledger-postings" tabIndex={-1}>Ledger postings</h4>
      {initialPostings?.reportHref && <Link className="text-link" href={initialPostings.reportHref}>← Back to report</Link>}
      <p className="muted">{scopeLabel(postingScope)}</p>
      {postingsError && <p className="form-error" role="alert">{postingsError}</p>}
      {postingsPending && <p className="muted" role="status">Loading postings…</p>}
      {postings && (postings.rows.length ? <div className="case-table-scroll" role="region" tabIndex={0} aria-label="Matching ledger postings">
        <table className="case-table finance-table"><thead><tr>
          <th scope="col">Period</th><th scope="col">Journal</th><th scope="col">Description</th><th scope="col">Account</th>
          <th scope="col">Cost centre</th><th scope="col">Debit</th><th scope="col">Credit</th>
          {canDraft && <th scope="col">Review</th>}
        </tr></thead><tbody>{postings.rows.map((row) => <RecordRow key={row.id}>
          <td>{row.period}</td><th scope="row">{postingScope.journal ? row.journal : <button data-row-action type="button" className="text-link"
            aria-label={`View journal ${row.journal}`} onClick={() => {
              journalParent.current = postingScope;
              void viewPostings({ period: row.period, journal: row.journal });
            }}>
            {row.journal}</button>}</th><td>{row.description || "—"}</td><td>{row.account}</td><td>{row.costCenter}</td>
          <td>{amount(row.debit)}</td><td>{amount(row.credit)}</td>
          {canDraft && <td>{row.period === period && <Link className="text-link" prefetch={false}
            href={explainHref(reviewHref, row.account, row.costCenter, row.journal)}>Explain variance</Link>}</td>}
        </RecordRow>)}</tbody></table>
      </div> : <p className="muted" role="status">No postings match this scope.</p>)}
      <div className="finance-analysis-actions">
        {postingScope.journal && <button type="button" className="button button-secondary"
          onClick={() => void viewPostings(journalParent.current ?? { ...scope, period: postingScope.period })}>View scoped postings</button>}
        {postings?.next != null && <button type="button" className="button button-secondary" disabled={postingsPending}
          onClick={() => void viewPostings(postingScope, postings.next ?? undefined)}>Load more postings</button>}
        <button type="button" className="button button-secondary" onClick={() => {
          clearPostings(); questionInput.current?.focus();
        }}>Close postings</button>
      </div>
    </section>}
  </section>;
}
