"use client";

import { needsHr, ruleLabel, type Draft } from "@/lib/process";

export function RequestOutcome({ definition, values, hrReviewerName, managerName }: {
  definition: Draft; values?: Record<string, string>; hrReviewerName: string | null; managerName?: string | null;
}) {
  const rule = definition.escalation;
  const answer = rule && values?.[rule.field];
  const selected = Boolean(answer);
  const escalates = selected && needsHr(definition, values ?? {});
  const manager = managerName ?? "The assigned manager";
  const reviewer = hrReviewerName ?? "an HR reviewer";
  const escalation = rule && (!selected || escalates);
  return <section className="request-outcome" aria-labelledby="request-outcome-title" aria-live="polite">
    <h2 id="request-outcome-title">What happens next</h2>
    <p>{manager} {escalation ? "reviews your request first." : "reviews and decides on your request."}</p>
    {escalation && <p>{escalates ? `If approved, ${reviewer} makes the final decision.` :
      `When ${ruleLabel(definition)}, an approved request goes to ${reviewer} for a final decision.`}</p>}
  </section>;
}
