"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { saveLedgerVariance } from "../../app/finance/actions";
import { formatLedgerAmount as amount, ledgerComparisons, type LedgerAnalysisEvidence, type LedgerComparison,
  type LedgerPostingScope } from "@/lib/finance-ledger-types";

export type VarianceDraft = {
  requestId: string;
  comparison: LedgerComparison;
  basisPeriod: string | null;
  row: LedgerAnalysisEvidence;
  savedId?: string;
};

export function FinanceVarianceDraft({ domainId, period, draft, reviewHref, onViewPostings, onSaved, onClose }: {
  domainId: string; period: string; draft: VarianceDraft; reviewHref: string;
  onViewPostings: (scope: LedgerPostingScope) => void; onSaved: (id: string) => void; onClose: () => void;
}) {
  const id = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [note, setNote] = useState(draft.row.varianceDraft?.note ?? "");
  const [error, setError] = useState<{ fingerprint: string; text: string }>();
  const [pending, startTransition] = useTransition();
  const { row, comparison, basisPeriod } = draft;
  const fingerprint = row.varianceDraft?.fingerprint;
  const dimensions = { account: row.account, costCenter: row.costCenter };
  useEffect(() => { heading.current?.focus(); }, [fingerprint]);

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || !fingerprint || note.trim().length < 4) return;
    setError(undefined);
    startTransition(async () => {
      try {
        const result = await saveLedgerVariance(domainId, { ...dimensions, period, comparison, note,
          requestId: draft.requestId, fingerprint });
        if ("id" in result) onSaved(result.id);
        else setError({ fingerprint, text: result.error });
      } catch {
        setError({ fingerprint, text: "The variance review could not be saved. Try again." });
      }
    });
  }

  return <section className="finance-analysis-result finance-variance-draft" aria-labelledby={`${id}-heading`}>
    <h4 id={`${id}-heading`} tabIndex={-1} ref={heading}>Variance review draft</h4>
    <p className="muted">{period} · {row.account} / {row.costCenter} · {ledgerComparisons[comparison]}
      {basisPeriod && basisPeriod !== period ? ` · ${basisPeriod}` : ""}</p>
    <dl className="finance-variance-figures">
      <div><dt>Actual</dt><dd>{amount(row.actual)}</dd></div>
      <div><dt>Comparison</dt><dd>{amount(row.comparison)}</dd></div>
      <div><dt>Variance</dt><dd>{amount(row.variance)}</dd></div>
    </dl>
    {draft.savedId ? <>
      <p role="status">Variance review saved.</p>
      <div className="finance-analysis-actions">
        <Link className="button button-primary" href={`${reviewHref}#variance-${draft.savedId}`}>Open Month-end review</Link>
        <button type="button" className="button button-secondary" onClick={onClose}>Close</button>
      </div>
    </> : <form className="finance-form" onSubmit={submit}>
      <label>Investigation note<textarea value={note} onChange={(event) => setNote(event.target.value)}
        minLength={4} maxLength={2000} required disabled={pending} aria-describedby={`${id}-help`} /></label>
      <p id={`${id}-help`} className="field-hint">{row.varianceDraft?.note && "AI suggested a starting note. Check it against the postings and edit it as needed. "}
        Saving opens a variance in Month-end review and assigns it to you.</p>
      <div className="finance-analysis-actions">
        <button type="submit" className="button button-primary" disabled={pending || note.trim().length < 4}>
          {pending ? "Saving…" : "Save variance review"}</button>
        <button type="button" className="button button-secondary" onClick={() => onViewPostings({ period, ...dimensions })}>
          View current postings</button>
        {comparison === "previous" && basisPeriod && <button type="button" className="button button-secondary"
          onClick={() => onViewPostings({ period: basisPeriod, ...dimensions })}>View {basisPeriod} postings</button>}
        <button type="button" className="button button-secondary" disabled={pending} onClick={onClose}>Discard draft</button>
      </div>
      {error && error.fingerprint === fingerprint && <p className="form-error" role="alert">{error.text}</p>}
    </form>}
  </section>;
}
