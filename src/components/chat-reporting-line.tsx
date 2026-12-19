"use client";

import Link from "next/link";
import { useState } from "react";
import type { ReportingDraft } from "@/lib/organisation";
import { saveChatManager } from "../../app/objects/employees/actions";

export function ChatReportingLine({draft, actorId, finish}: {
  draft: ReportingDraft; actorId: string; finish: (content: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function apply() {
    setSaving(true);
    setError("");
    const {personId, expectedRevision, managerId, managerRevision} = draft;
    try {
      const result = await saveChatManager({actorId, personId, expectedRevision, managerId, managerRevision});
      if ("error" in result) setError(result.error);
      else finish(`Reporting line updated. ${draft.employee} now reports to ${draft.manager}.`);
    } catch {
      setError("Couldn’t confirm the save. Check the Employee list before retrying.");
    } finally { setSaving(false); }
  }
  return <div className="chat-titles" role="group" aria-label="Review reporting line">
    <dl className="chat-reporting-line">
      <div><dt>Employee</dt><dd>{draft.employee}</dd></div>
      <div><dt>Current manager</dt><dd>{draft.previousManager ?? "No manager"}</dd></div>
      <div><dt>New manager</dt><dd>{draft.manager}</dd></div>
    </dl>
    <p>{draft.kind === "account" ? "Future manager reviews will go to the new manager. Existing cases and access roles stay unchanged."
      : "This updates the directory and organisation chart only."}</p>
    {error && <p role="alert">{error}</p>}
    <div>
      <button className="button button-primary" type="button" disabled={saving}
        onClick={apply}>{saving ? "Applying…" : "Apply reporting change"}</button>
      <button className="trace-control" type="button" disabled={saving}
        onClick={() => finish("Reporting preview discarded. No changes were made.")}>Discard</button>
      <Link href={"/objects/employees?person=" + draft.personId}>Employee list</Link>
    </div>
  </div>;
}
