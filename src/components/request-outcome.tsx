"use client";

import { needsHr, ruleLabel, type Draft } from "@/lib/process";

export function RequestOutcome({ definition, values, hrReviewerName, managerName, responderName }: {
  definition: Draft; values?: Record<string, string>; hrReviewerName: string | null; managerName?: string | null; responderName?: string | null;
}) {
  if (definition.service) return <section className="request-outcome" aria-labelledby="request-outcome-title">
    <h2 id="request-outcome-title">What happens next</h2>
    <p>{responderName ? `This goes directly to ${responderName}.` : "A department responder handles this case."} You can track progress and reply in My requests.</p>
    <p>Only you and the assigned responder can see your answers. Leave passwords and access codes out.</p>
  </section>;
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
