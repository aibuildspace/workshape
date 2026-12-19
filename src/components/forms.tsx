"use client";

import { useActionState, useEffect, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { login, reviewRequest, sendRequest } from "../../app/actions";
import { clarificationReasons } from "@/lib/clarification";
import { retainRequestAnswers, type Draft } from "@/lib/process";
import type { WorkOrigin } from "@/lib/work-navigation";
import { RequestFields } from "./request-fields";
import { RequestOutcome } from "./request-outcome";

export function SignIn() {
  const [state, formAction, pending] = useActionState(login, {});
  const [email, setEmail] = useState("");
  return <form className="stack" action={formAction}>
    <label>Email<input name="email" type="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
    <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
    {state.error && <p className="notice error" role="alert">{state.error}</p>}
    <button className="button button-primary" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
  </form>;
}

export function RequestForm({ processId, version, definition, hrReviewerName, managerName, responderName, requestKey, requesterId, origin }: {
  processId: string; version: number; definition: Draft; hrReviewerName: string | null; managerName?: string; responderName?: string | null;
  requestKey: string; requesterId: string; origin?: WorkOrigin;
}) {
  const router = useRouter();
  const [refreshing, refresh] = useTransition();
  const [state, formAction, pending] = useActionState(sendRequest.bind(null, processId, version, requestKey, requesterId, origin), {});
  const errorRef = useRef<HTMLParagraphElement>(null);
  const [entry, setEntry] = useState({
    version, fields: definition.fields, values: {} as Record<string, string>, updated: false, discarded: false,
  });
  if (entry.version !== version) {
    const values = retainRequestAnswers(entry.fields, definition.fields, entry.values);
    setEntry({ version, fields: definition.fields, values, updated: true,
      discarded: Object.values(entry.values).filter(Boolean).length > Object.keys(values).length });
  }
  const stale = Boolean(state.latestFormVersion && state.latestFormVersion > version);
  const error = stale || !state.latestFormVersion ? state.error : undefined;
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error, state]);
  return <form className="intake-form" aria-label="Request form" action={formAction}>
    <div className="panel intake-questions stack">
      <h2>Request details</h2>
      {entry.updated && !stale && <p className="notice" role="status">
        This form was updated. {entry.discarded && "Some answers need to be entered again. "}
        Check your answers and the review steps before submitting.
      </p>}
      <RequestFields fields={definition.fields} values={entry.values}
        onValueChange={(key, value) => setEntry((current) => ({ ...current, values: { ...current.values, [key]: value } }))} />
    </div>
    <RequestOutcome definition={definition} values={entry.values} hrReviewerName={hrReviewerName} managerName={managerName} responderName={responderName} />
    <div className="intake-actions stack">
      {error && <p className="notice error" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}
      {stale
      ? <button type="button" className="button button-primary" disabled={refreshing}
          onClick={() => refresh(() => router.refresh())}>{refreshing ? "Loading…" : "Load latest form"}</button>
      : <button className="button button-primary" disabled={pending || refreshing}>{pending ? "Submitting…" : "Submit request"}</button>}
    </div>
  </form>;
}

export function ReviewForm({ id, eventId, respond, origin, sendsToHr, hrReviewerName, fields, answers, serviceStatus }: {
  id: string; eventId: number; respond: boolean; origin: WorkOrigin;
  sendsToHr: boolean; hrReviewerName: string | null; serviceStatus?: "service_assigned" | "in_progress";
  fields?: Draft["fields"]; answers?: Record<string, string>;
}) {
  const [state, formAction, pending] = useActionState(reviewRequest.bind(null, id, eventId, origin), {});
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (state.error) errorRef.current?.focus(); }, [state]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [corrected, setCorrected] = useState(answers ?? {});
  const noteVisibilityId = useId();
  const [decision, setDecision] = useState(respond ? "respond" : "");
  const [clarificationReason, setClarificationReason] = useState("");
  const actions: Record<string, string> = {
    respond: "Send information", approve: sendsToHr ? `Approve and send to ${hrReviewerName ?? "HR"}` : "Approve request",
    decline: "Decline request", request_information: "Send question",
    start: "Confirm start", resolve: "Record resolution", close: "Close without resolution",
  };
  const optional = decision === "approve" || decision === "start";
  const noteLabel = decision === "resolve" ? "Resolution" : decision === "close" ? "Reason for closing" : decision === "start" ? "Progress note" :
    respond ? "Additional information" : decision === "decline" ? "Reason for declining" :
    decision === "request_information" ? "What information do you need?" : "Decision note";
  return <form className="stack case-action-form" action={formAction}>
    <input type="hidden" name="decision" value={decision} />
    {!respond && <fieldset className="case-decision-options" disabled={pending}><legend>Choose an action</legend>
      <div role="group" aria-label="Review actions">
        {serviceStatus ? <>
          {serviceStatus === "service_assigned" && <button type="button" aria-pressed={decision === "start"} onClick={() => setDecision("start")}>Start work</button>}
          <button type="button" aria-pressed={decision === "resolve"} onClick={() => setDecision("resolve")}>Resolve</button>
        </> : <button type="button" aria-pressed={decision === "approve"} onClick={() => setDecision("approve")}>Approve</button>}
        <button type="button" aria-pressed={decision === "request_information"}
          onClick={() => setDecision("request_information")}>Request information</button>
        {serviceStatus ? <button type="button" aria-pressed={decision === "close"} onClick={() => setDecision("close")}>Close unresolved</button> :
          <button type="button" aria-pressed={decision === "decline"} onClick={() => setDecision("decline")}>Decline</button>}
      </div>
    </fieldset>}
    {decision === "approve" && sendsToHr && <p className="notice" role="status">
      This approval sends the request to {hrReviewerName ?? "the assigned HR reviewer"} for a final decision.
    </p>}
    {decision === "request_information" && <label>Why more information is needed
      <select name="clarificationReason" required value={clarificationReason}
        onChange={(event) => setClarificationReason(event.target.value)}>
        <option value="">Choose a reason</option>
        {clarificationReasons.map((reason) => <option key={reason.code} value={reason.code}>{reason.label}</option>)}
      </select>
      <small className="muted">This category appears in the shared case history and aggregate process reporting.</small>
    </label>}
    {decision && <label>
      <span id={`${noteVisibilityId}-label`}>{noteLabel}{optional && <small className="optional">Optional</small>}</span>
      <textarea rows={3} name="note" value={notes[decision] ?? ""} onChange={(event) => {
        const value = event.target.value;
        setNotes((current) => ({ ...current, [decision]: value }));
      }}
        maxLength={4000} required={!optional} aria-labelledby={`${noteVisibilityId}-label`} aria-describedby={noteVisibilityId} />
      <small className="muted" id={noteVisibilityId}>Visible to the requester and {serviceStatus ? "assigned responder" : "reviewers on this case"}.</small>
    </label>}
    {respond && fields && fields.length > 0 && <details className="correction-fields" onInvalidCapture={(event) => {
      event.currentTarget.open = true;
    }}>
      <summary>Correct submitted answers</summary>
      <p className="field-hint">Previous and corrected answers stay in the shared case history.</p>
      <div className="stack"><RequestFields fields={fields} values={corrected}
        onValueChange={(key, value) => setCorrected((current) => ({ ...current, [key]: value }))} /></div>
    </details>}
    {state.error && <p className="notice error" ref={errorRef} tabIndex={-1} role="alert">{state.error}</p>}
    {decision && <div><button className={`button ${decision === "decline" || decision === "close" ? "button-danger" : "button-primary"}`}
      disabled={pending}>{pending ? "Saving…" : actions[decision]}</button></div>}
  </form>;
}
