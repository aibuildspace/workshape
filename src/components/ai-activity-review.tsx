"use client";

import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import {
  aiCriterionRatings, aiQualityRubric, aiReviewCriteria, aiReviewReasons,
  type AiCriterionRating, type AiReviewCriteria, type AiReviewOutcome, type AiReviewReason,
} from "@/lib/ai-activity-types";

export function AiActivityReview({
  id, initialScore = null, initialOutcome = null, initialReason = null, initialCriteria = null, refreshOnSave = true, onSaved,
}: {
  id: string; initialScore?: number | null; initialOutcome?: AiReviewOutcome | null;
  initialReason?: AiReviewReason | null; initialCriteria?: AiReviewCriteria | null; refreshOnSave?: boolean;
  onSaved?: (score: number) => void;
}) {
  const router = useRouter();
  const fieldId = useId();
  const [score, setScore] = useState(initialScore ?? 0);
  const [outcome, setOutcome] = useState<AiReviewOutcome | "">(initialOutcome ?? "");
  const [reason, setReason] = useState<AiReviewReason | "">(initialReason ?? "");
  const [criteria, setCriteria] = useState(initialCriteria ?? {});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const needsReason = score > 0 && score <= 3;

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!score || busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch(`/api/ai-activity/${id}/review`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ score, outcome: outcome || null, reason: reason || null, criteria }),
      });
      const result = await response.json();
      if (!response.ok) {
        setError(result.error ?? "Could not save the review.");
        return;
      }
      setSaved(true);
      onSaved?.(score);
      if (refreshOnSave) router.refresh();
    } catch {
      setError("Could not save the review. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <form className="ai-trace-review" onSubmit={submit} onChange={() => { if (saved) setSaved(false); }}>
    <fieldset disabled={busy}>
      <div className="ai-review-overall">
        <div>
          <label htmlFor={`${fieldId}-quality`}>Overall quality</label>
          <select id={`${fieldId}-quality`} value={score || ""} onChange={(event) => setScore(Number(event.target.value))} required>
            <option value="">Choose a score</option>
            {Object.entries(aiQualityRubric).map(([value, label]) => <option key={value} value={value}>{value} · {label}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor={`${fieldId}-outcome`}>Did you use it?</label>
          <select id={`${fieldId}-outcome`} value={outcome} onChange={(event) => setOutcome(event.target.value as AiReviewOutcome | "")}>
            <option value="">No outcome yet</option><option value="used">Yes</option><option value="not_used">No</option>
          </select>
        </div>
        <div>
          <label htmlFor={`${fieldId}-reason`}>{needsReason ? "Main issue (required)" : "Main issue (optional)"}</label>
          <select id={`${fieldId}-reason`} value={reason} required={needsReason}
            onChange={(event) => setReason(event.target.value as AiReviewReason | "")}>
            <option value="">{needsReason ? "Choose an issue" : "No issue selected"}</option>
            {Object.entries(aiReviewReasons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
      </div>
      <details className="ai-trace-details ai-review-criteria" open={initialCriteria ? Object.keys(initialCriteria).length > 0 || undefined : undefined}>
        <summary>Rate individual criteria</summary>
        <div>
          {(Object.keys(aiReviewCriteria) as (keyof AiReviewCriteria)[]).map((key) => <div key={key}>
            <label htmlFor={`${fieldId}-${key}`}>{aiReviewReasons[key]}</label>
            <small id={`${fieldId}-${key}-hint`}>{aiReviewCriteria[key]}</small>
            <select id={`${fieldId}-${key}`} value={criteria[key] ?? ""} aria-describedby={`${fieldId}-${key}-hint`}
              onChange={(event) => setCriteria({ ...criteria, [key]: (event.target.value || undefined) as AiCriterionRating | undefined })}>
              <option value="">Not assessed</option>
              {Object.entries(aiCriterionRatings).map(([rating, label]) => <option key={rating} value={rating}>{label}</option>)}
            </select>
          </div>)}
        </div>
      </details>
      <div className="ai-review-actions">
        <button className="button button-primary" type="submit" disabled={busy || !score}>{busy ? "Saving…" : "Save review"}</button>
        {saved && <p className="muted" role="status">Review saved.</p>}
      </div>
    </fieldset>
    {error && <p className="notice error" role="alert">{error}</p>}
  </form>;
}
