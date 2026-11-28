"use client";

import { needsHr, ruleLabel, type Draft } from "@/lib/process";

export function RequestOutcome({ definition, values, hrReviewerName, managerName }: {
  definition: Draft; values?: Record<string, string>; hrReviewerName: string | null; managerName?: string | null;
}) {
  const rule = definition.escalation;
  const answer = rule && values?.[rule.field];
  const selected = Boolean(answer);
  const escalates = selected && needsHr(definition, values ?? {});
  const reviewer = hrReviewerName ?? "an HR reviewer";
  return <section className="request-outcome" aria-labelledby="request-outcome-title" aria-live="polite">
    <h2 id="request-outcome-title">Approval path</h2>
    <p>{managerName ?? "The assigned manager"} reviews the request. {rule ? selected ? escalates
      ? `If approved, ${reviewer} makes the final decision.`
      : "The manager makes the final decision."
      : `When ${ruleLabel(definition)}, an approved request goes to ${reviewer} for a final decision.`
      : null}</p>
  </section>;
}
