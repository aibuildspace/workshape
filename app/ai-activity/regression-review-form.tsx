"use client";

import { useActionState, useState } from "react";
import { chatRegressionDecisions, type ChatRegressionDecision } from "@/lib/ai-activity-types";
import { saveRegressionReview } from "./actions";

export function RegressionReviewForm({ runId, decision, previousReviewId }: {
  runId: string;
  decision?: ChatRegressionDecision;
  previousReviewId?: string;
}) {
  const [state, action, pending] = useActionState(saveRegressionReview, {});
  const [selected, setSelected] = useState(decision ?? "");
  return <form className="ai-regression-review-form" action={action}>
    <input type="hidden" name="runId" value={runId} />
    <input type="hidden" name="previousReviewId" value={previousReviewId ?? ""} />
    <label htmlFor="regression-review-decision">Review decision</label>
    <select id="regression-review-decision" name="decision" value={selected} required
      onChange={(event) => setSelected(event.target.value as ChatRegressionDecision)}>
      <option value="" disabled>Choose a decision</option>
      {Object.entries(chatRegressionDecisions).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
    </select>
    <button className="trace-control is-primary" type="submit" disabled={pending || !selected || selected === decision}>
      {pending ? "Saving review…" : "Save review"}
    </button>
    {state.error ? <p className="form-error" role="alert">{state.error}</p> :
      <p className="field-hint" role="status">{state.saved ? "Review saved." : ""}</p>}
  </form>;
}
