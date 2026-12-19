"use client";

import Link from "next/link";
import { useState } from "react";
import type { TitleDraft } from "@/lib/organisation";
import { saveChatTitles } from "../../app/objects/employees/actions";

export function ChatJobTitles({draft, actorId, finish}: {
  draft: TitleDraft; actorId: string; finish: (content: string) => void;
}) {
  const [titles, setTitles] = useState(() => draft.rows.map(row => row.jobTitle));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const changed = titles.filter((title, i) => title.trim() !== draft.rows[i].currentTitle).length;
  async function apply() {
    setSaving(true);
    setError("");
    try {
      const changes = draft.rows.map(({personId, expectedRevision}, i) => ({personId, expectedRevision, jobTitle: titles[i]}));
      const result = await saveChatTitles({actorId, everyone: draft.everyone, changes});
      if ("error" in result) setError(result.error);
      else finish(`Updated ${result.updated} job ${result.updated === 1 ? "title" : "titles"} in the Employee list. Access and reporting lines are unchanged.`);
    } catch {
      setError("Couldn’t confirm the save. Check the Employee list before retrying.");
    } finally { setSaving(false); }
  }
  return <div className="chat-titles" role="group" aria-label="Review job titles">
    <p>Only job titles will change. Access and reporting lines stay the same.</p>
    {draft.rows.map((row, i) => <label key={row.personId}>
      <span>{row.name}<small>{[row.department, row.currentTitle || "No current title"].filter(Boolean).join(" · ")}</small></span>
      <input aria-label={"Job title for " + row.name} value={titles[i]} maxLength={100} required disabled={saving}
        onChange={event => setTitles(titles.map((title, index) => index === i ? event.target.value : title))}/>
    </label>)}
    {error && <p role="alert">{error}</p>}
    <div>
      <button className="button button-primary" type="button" disabled={saving || !changed || titles.some(t => !t.trim())}
        onClick={apply}>{saving ? "Applying…" : `Apply job titles (${changed})`}</button>
      <button className="trace-control" type="button" disabled={saving}
        onClick={() => finish("Job title preview discarded. No changes were made.")}>Discard</button>
      <Link href="/objects/employees">Employee list</Link>
    </div>
  </div>;
}
