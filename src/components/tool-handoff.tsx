"use client";

import Link from "next/link";
import { useRef, useState, useTransition } from "react";
import { reviewToolHandoff } from "../../app/team/[id]/actions";
import type { HandoffSource, HandoffState } from "@/lib/tool-handoffs";

type Props = {
  source: HandoffSource;
  choices: { id: string; name: string }[];
  department: string;
  saved?: HandoffState;
  stock?: { name: string; code: string; unit: string; quantity: number; reorderLevel: number; period: string };
};

export function ToolHandoff({ source, choices, department, saved, stock }: Props) {
  const panel = useRef<HTMLDetailsElement>(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const draft = saved?.draft;
  const data = draft?.fields;
  const action = data && "assigneeId" in data ? data : undefined;
  const spend = data && "financeId" in data ? data : undefined;
  const destination = choices.find(item => item.id === (action?.assigneeId ?? spend?.financeId));
  const outdated = !!draft && (draft.version !== source.version || !destination);
  const label = stock ? "purchase request" : "follow-up action";

  function change(operation: "review" | "confirm" | "discard", form?: HTMLFormElement) {
    const values: Record<string, FormDataEntryValue | null> | undefined = form && Object.fromEntries(new FormData(form));
    if (values && !stock && !values.dueDate) values.dueDate = null;
    setError("");
    start(async () => {
      try {
        const result = await reviewToolHandoff({ operation, source, reviewId: draft?.reviewId ?? null,
          ...(values && { fields: values }) });
        if (result.error) { setError(result.error); return; }
        setEditing(false);
        if (panel.current && operation !== "review") panel.current.open = false;
        panel.current?.querySelector("summary")?.focus();
      } catch { setError("Could not confirm this change. Reload to check the saved draft or result."); }
    });
  }

  return <div className="tool-handoff">
    {saved?.href && <p role="status">
      <Link className="text-link" href={saved.href}>{stock ? "View latest spend request" : "View latest action"}</Link>
    </p>}
    <details className="team-history" ref={panel}>
      <summary>{draft ? (stock ? "Review purchase draft" : "Review action draft") :
        (saved?.href ? "Draft another " : "Draft ") + label}</summary>
      <p className="field-hint">{stock ?
        "Your draft is private. Submission shares the fields below with the selected Finance department for approval. Stock stays unchanged." :
        `Your draft is private. Assigning shares these fields with all of ${department}. Leave out private case details. The incident stays open.`}</p>
      {outdated && <p className="notice">The source or destination changed. Check the details and save a new review.</p>}
      {draft && data && !editing && !outdated ? <>
        <dl className="handoff-preview">
          <div><dt>{stock ? "Finance department" : "Assign to"}</dt><dd>{destination?.name}</dd></div>
          <div><dt>Title</dt><dd>{data.title}</dd></div>
          {action && <>
            <div><dt>Details</dt><dd>{action.details || "None"}</dd></div>
            <div><dt>Due date</dt><dd>{action.dueDate || "None"}</dd></div>
          </>}
          {spend && <>
            <div><dt>Period</dt><dd>{spend.period}</dd></div>
            <div><dt>Account</dt><dd>{spend.account}</dd></div>
            <div><dt>Cost centre</dt><dd>{spend.costCenter}</dd></div>
            <div><dt>Amount</dt><dd>{spend.amount}</dd></div>
            <div><dt>Reason</dt><dd>{spend.reason}</dd></div>
          </>}
        </dl>
        <div className="button-group">
          <button className="button button-primary" type="button" disabled={pending} onClick={() => change("confirm")}>
            {stock ? "Submit to Finance" : "Confirm and assign"}</button>
          <button className="button button-secondary" type="button" disabled={pending}
            onClick={() => { setEditing(true); setError(""); }}>Edit draft</button>
        </div>
      </> : <form className="agent-form resource-form" onSubmit={event => {
        event.preventDefault(); change("review", event.currentTarget);
      }}>
        <fieldset disabled={pending}>
          <label>{stock ? "Finance department" : "Assign to"}
            <select name={stock ? "financeId" : "assigneeId"} required defaultValue={destination?.id ?? ""}>
              <option value="">Choose {stock ? "a department" : "a colleague"}</option>
              {choices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select></label>
          <label>{stock ? "Request title" : "Action title"}
            <input name="title" minLength={2} maxLength={stock ? 120 : 160} required
              defaultValue={data?.title ?? (stock ? ("Replenish " + stock.name).slice(0, 120) : "")} /></label>
          {stock ? <>
            <label>Period<input name="period" type="month" required defaultValue={spend?.period ?? stock.period} /></label>
            <div className="workplace-pair">
              <label>Account<input name="account" required maxLength={80} defaultValue={spend?.account} /></label>
              <label>Cost centre<input name="costCenter" required maxLength={80} defaultValue={spend?.costCenter} /></label>
            </div>
            <label>Amount<input name="amount" required inputMode="decimal" placeholder="0.00" maxLength={16} defaultValue={spend?.amount} /></label>
            <label>Reason<textarea name="reason" required minLength={4} maxLength={2000} rows={3}
              defaultValue={spend?.reason ?? `${stock.code} · ${stock.quantity} ${stock.unit} remaining. Reorder level ${stock.reorderLevel}.`} /></label>
          </> : <>
            <label>Action details<textarea name="details" rows={3} maxLength={2000} defaultValue={action?.details} /></label>
            <label>Due date<input name="dueDate" type="date" defaultValue={action?.dueDate ?? ""} /></label>
          </>}
          <button className="button button-primary" type="submit">Save and review draft</button>
        </fieldset>
      </form>}
      {draft && <button type="button" disabled={pending} className="button button-text" onClick={() => change("discard")}>
        Discard draft</button>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </details>
  </div>;
}
