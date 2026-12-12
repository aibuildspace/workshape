"use client";

import { useActionState } from "react";
import { saveChatPromptPilot } from "./actions";

export function ChatPromptPilotForm({ currentEventId, approval }: {
  currentEventId: string; approval?: { runId: string; reviewId: string };
}) {
  const [state, action, pending] = useActionState(saveChatPromptPilot, {});
  return <form className="ai-regression-review-form" action={action}>
    <input type="hidden" name="intent" value={approval ? "approve" : "stop"} />
    <input type="hidden" name="currentEventId" value={currentEventId} />
    {approval && <>
      <input type="hidden" name="runId" value={approval.runId} />
      <input type="hidden" name="reviewId" value={approval.reviewId} />
    </>}
    <button className={`trace-control${approval ? " is-primary" : ""}`} type="submit" disabled={pending}>
      {pending ? "Saving decision…" : approval ? "Approve for my chat" : "Return to standard chat"}
    </button>
    {state.error ? <p className="form-error" role="alert">{state.error}</p> :
      <p className="field-hint" role="status">{state.saved ? "Prompt pilot decision saved." : ""}</p>}
  </form>;
}
