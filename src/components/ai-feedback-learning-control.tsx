"use client";

import { useActionState } from "react";
import type { AiLearningKind } from "@/lib/ai-feedback";
import { updateFeedbackLearning } from "../../app/ai-activity/actions";

export function AiFeedbackLearningControl({ kind, enabled }: { kind: AiLearningKind; enabled: boolean }) {
  const [state, action, pending] = useActionState(updateFeedbackLearning, {});
  const activity = kind === "chat" ? "chat" : "app draft";
  const label = pending ? "Saving…" : enabled ? "Pause feedback learning" : "Enable feedback learning";
  return <form action={action} className="ai-learning-control">
    <input type="hidden" name="kind" value={kind} />
    <input type="hidden" name="enabled" value={String(!enabled)} />
    <button className="button button-secondary" disabled={pending}
      aria-label={`${label} for ${activity}`}>
      {label}
    </button>
    {state.error && <p role="alert" className="form-error">{state.error}</p>}
  </form>;
}
