"use client";

import { useState, useTransition } from "react";
import { saveRegisterChange, suggestFromNotes } from "../../app/team/[id]/actions";
import { catalogSearch } from "@/lib/department-navigation";
import type { RegisterSuggestion } from "@/lib/register-ai";
import type { RegisterEntry, registerWorkspace } from "@/lib/team-tools";
import { libraryToolManifest } from "@/lib/tool-manifests";

type Workspace = ReturnType<typeof registerWorkspace>;
type Entry = Workspace["entries"][number];
type View = Entry["status"] | "overdue" | "all";
const labels = {
  "decision-log": { noun: "decision", plural: "Decisions", title: "What was decided?", details: "Rationale",
    person: "Decision maker", date: "Decision date", close: "Supersede decision", reopen: "Reinstate decision" },
  "risk-register": { noun: "risk", plural: "Risks", title: "What could go wrong?", details: "Impact and mitigation",
    person: "Risk owner", date: "Review date", close: "Resolve risk", reopen: "Reopen risk" },
};
const shortDate = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeZone: "UTC" });
const time = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney" });
const empty = { title: "", details: "", person: "", date: null };

function EntryForm({ detail, suggestion, onSaved, onDismiss }: { detail: Workspace; suggestion?: RegisterSuggestion;
  onSaved: (title: string) => void; onDismiss?: () => void }) {
  const { toolId, domain } = detail;
  const text = labels[toolId];
  const [draft, setDraft] = useState<RegisterEntry>(() => {
    if (!suggestion) return empty;
    const { title, details, person, date } = suggestion;
    return { title, details, person, date };
  });
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    start(async () => {
      const result = await saveRegisterChange(domain.id, toolId, "create", draft);
      if (result.error) { setError(result.error); return; }
      setDraft(empty);
      onSaved(draft.title.trim());
    });
  }
  return <form className="agent-form register-entry" onSubmit={submit}>
    {suggestion && <div className="register-quote"><strong>From your notes</strong><blockquote>{suggestion.evidence}</blockquote></div>}
    <label>{text.title}<input required minLength={2} maxLength={160} disabled={pending} value={draft.title}
      onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
    <label>{text.details}<textarea rows={3} maxLength={2000} disabled={pending} value={draft.details}
      onChange={(event) => setDraft({ ...draft, details: event.target.value })} /></label>
    <div className="agent-fields">
      <label>{text.person}<input value={draft.person} maxLength={120} disabled={pending}
        onChange={(event) => setDraft({ ...draft, person: event.target.value })} /></label>
      <label>{text.date}<input type="date" value={draft.date ?? ""} disabled={pending}
        onChange={(event) => setDraft({ ...draft, date: event.target.value || null })} /></label>
    </div>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="button-group">
      <button className="button button-primary" disabled={pending}>{pending ? "Saving…" : `Record ${text.noun}`}</button>
      {onDismiss && <button type="button" className="button button-secondary" disabled={pending} onClick={onDismiss}>Dismiss</button>}
    </div>
  </form>;
}

function Notes({ detail, onSaved }: { detail: Workspace; onSaved: (title: string) => void }) {
  const { toolId, domain } = detail;
  const [notes, setNotes] = useState("");
  const [proposals, setProposals] = useState<RegisterSuggestion[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [pending, start] = useTransition();
  function suggest() {
    setError(""); setNotice("");
    start(async () => {
      const result = await suggestFromNotes(domain.id, toolId, notes);
      if (!result.suggestions) { setError(result.error); return; }
      setProposals(result.suggestions);
      setNotice(result.suggestions.length ? "Check each suggestion against its quote. Edit, record or dismiss it." :
        `No explicit ${labels[toolId].plural.toLowerCase()} found. You can enter one manually.`);
    });
  }
  function remove(item: RegisterSuggestion) {
    setProposals((current) => current.filter((other) => other !== item));
    setNotice("");
  }
  return <div className="register-notes">
    <label>Notes<textarea rows={5} maxLength={12000} value={notes} readOnly={pending || !!proposals.length}
      onChange={(event) => { setNotes(event.target.value); setError(""); setNotice(""); }} /></label>
    <p className="field-hint">Suggest with AI sends these notes to the provider. Your department sees only the entries you record.</p>
    {!proposals.length && <button type="button" className="button button-secondary" disabled={pending || notes.trim().length < 5}
      onClick={suggest}>{pending ? "Reading notes…" : "Suggest with AI"}</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <p role="status">{notice || (proposals.length ? `${proposals.length} left to review` : "")}</p>
    {proposals.map((item) => <EntryForm key={item.title} detail={detail} suggestion={item}
      onDismiss={() => remove(item)} onSaved={(title) => { remove(item); onSaved(title); }} />)}
  </div>;
}

type UpdateProps = { detail: Workspace; item: Entry; onChanged: (message: string) => void };

function EntryUpdate({ detail, item, onChanged, review = false }: UpdateProps & { review?: boolean }) {
  const { domain, toolId } = detail;
  const text = labels[toolId];
  const [reason, setReason] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const next = review || item.status === "closed" ? "active" : "closed";
  const action = review ? "Review risk" : next === "closed" ? text.close : text.reopen;
  function change(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    start(async () => {
      const result = await saveRegisterChange(domain.id, toolId, "update", {
        id: item.id, expectedRevision: item.revision, status: next, reason, ...(review ? { nextReviewDate: date } : {}),
      });
      if (result.error) { setError(result.error); return; }
      onChanged(review ? `Next review for “${item.title}” is ${shortDate.format(new Date(date))}.` :
        `“${item.title}” is now ${libraryToolManifest(toolId).workflow.states[next].toLowerCase()}.`);
    });
  }
  return <details className="team-history">
    <summary>{action}</summary>
    <form className="agent-form" onSubmit={change}>
      <label>{review ? "Review note" : "Reason for change"}<textarea required minLength={5} maxLength={1000} value={reason} disabled={pending}
        onChange={(event) => setReason(event.target.value)} /></label>
      {review && <label>Next review date<input type="date" required value={date} disabled={pending}
        onChange={(event) => setDate(event.target.value)} /></label>}
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button button-secondary" disabled={pending}>{pending ? "Saving…" : review ? "Record review" : action}</button>
    </form>
  </details>;
}

function EntryCard({ detail, item, overdue, onChanged }: UpdateProps & { overdue: boolean }) {
  const { domain, toolId } = detail;
  const text = labels[toolId];
  const states = libraryToolManifest(toolId).workflow.states;
  return <article className="panel content-panel team-item register-card">
    <div className="team-item-head"><h3>{item.title}</h3>
      <span className="team-status" data-overdue={overdue}>{overdue ? "Review overdue" : states[item.status]}</span>
    </div>
    {item.details && <p>{item.details}</p>}
    {(item.person || item.date) && <p className="muted">{[
      item.person && `${text.person} · ${item.person}`,
      item.date && `${text.date} · ${shortDate.format(new Date(item.date))}`,
    ].filter(Boolean).join("  /  ")}</p>}
    <details className="team-history">
      <summary>History · {item.events.length + 1}</summary>
      <ol><li><strong>Recorded</strong><small>{item.createdBy} · {time.format(new Date(item.createdAt))}</small>
        {toolId === "risk-register" && item.originalDate && <small>Initial review · {shortDate.format(new Date(item.originalDate))}</small>}</li>
        {item.events.map((event, index) => <li key={index}><strong>{event.nextReviewDate ?
          `Reviewed · Next review ${shortDate.format(new Date(event.nextReviewDate))}` : states[event.status]}</strong>
          <small>{event.actorName} · {time.format(new Date(event.createdAt))}</small><p>{event.reason}</p></li>)}</ol>
    </details>
    {domain.canManage && <div className="register-controls">
      {toolId === "risk-register" && item.status === "active" &&
        <EntryUpdate detail={detail} item={item} onChanged={onChanged} review />}
      <EntryUpdate detail={detail} item={item} onChanged={onChanged} />
    </div>}
  </article>;
}

export function TeamRegister({ detail, aiAvailable }: { detail: Workspace; aiAvailable: boolean }) {
  const { toolId, entries } = detail;
  const text = labels[toolId];
  const manifest = libraryToolManifest(toolId);
  const states = manifest.workflow.states;
  const [mode, setMode] = useState<"manual" | "notes" | null>(entries.length ? null : "manual");
  const [view, setView] = useState<View>("active");
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState("");
  const matches = catalogSearch(query);
  const overdue = (item: Entry) => toolId === "risk-register" && item.status === "active" && !!item.date && item.date < detail.today;
  const visible = entries.filter((item) => matches(item.title, item.details, item.person) &&
    (view === "all" || view === item.status || (view === "overdue" && overdue(item))));
  const filters: View[] = toolId === "risk-register" ? ["active", "overdue", "closed", "all"] : ["active", "closed", "all"];
  function saved(title: string) {
    setView("active"); setQuery(""); setMessage(`Recorded “${title}”.`);
    if (mode === "manual") setMode(null);
  }
  return <div className="team-workspace team-register">
    <div className="register-compose">
      <div className="button-group">
        <button type="button" className={mode === "notes" ? "button button-secondary" : "button button-primary"}
          aria-expanded={mode === "manual"} aria-controls="manual-entry"
          onClick={() => { setMessage(""); setMode(mode === "manual" ? null : "manual"); }}>New {text.noun}</button>
        {aiAvailable && <button type="button" className={mode === "notes" ? "button button-primary" : "button button-secondary"} aria-expanded={mode === "notes"}
          aria-controls="notes-entry" onClick={() => { setMessage(""); setMode(mode === "notes" ? null : "notes"); }}>
          {manifest.skills.extract.name} with AI</button>}
      </div>
      <div className="panel content-panel" id="manual-entry" hidden={mode !== "manual"}>
        <p className="muted">Department members can see saved {text.plural.toLowerCase()}. Only the first field is required.</p>
        <EntryForm detail={detail} onSaved={saved} />
      </div>
      {aiAvailable && <div className="panel content-panel" id="notes-entry" hidden={mode !== "notes"}>
        <Notes detail={detail} onSaved={saved} />
      </div>}
    </div>
    <section aria-labelledby="register-heading">
      <div className="team-action-toolbar">
        <h2 id="register-heading">{text.plural} <span className="team-count">{visible.length}</span></h2>
        <input type="search" aria-label={`Search ${text.plural.toLowerCase()}`} placeholder={`Search title, details or ${text.person.toLowerCase()}`}
          value={query} maxLength={100} onChange={(event) => { setQuery(event.target.value); setMessage(""); }} />
      </div>
      <div className="workspace-views team-action-views" role="group" aria-label={`Filter ${text.plural.toLowerCase()}`}>
        {filters.map((filter) => <button key={filter} type="button" aria-pressed={view === filter}
          onClick={() => { setView(filter); setMessage(""); }}>
          {filter === "overdue" ? "Review overdue" : filter === "all" ? "All" : states[filter]}</button>)}
      </div>
      {message && <p className="notice" role="status">{message}</p>}
      {visible.length ? <div className="team-items">{visible.map((item) =>
        <EntryCard key={`${item.id}:${item.revision}`} detail={detail} item={item} overdue={overdue(item)}
          onChanged={setMessage} />)}</div> :
        <p className="muted team-list-empty">{entries.length ? "No matches in this view." : `No ${text.plural.toLowerCase()} yet.`}</p>}
    </section>
  </div>;
}
