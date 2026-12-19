"use client";

import Link from "next/link";
import Form from "next/form";
import { catalogSearch } from "@/lib/department-navigation";
import { withToolContext, type ToolContext } from "@/lib/tool-navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { teamMutation } from "../../app/team/[id]/actions";
import type { actionWorkspace, documentWorkspace } from "@/lib/team-tools";
import { documentFilters, teamActionHref } from "@/lib/team-views";
import { withWorkOrigin, type WorkOrigin } from "@/lib/work-navigation";
import { WorkCompletion, type CompletionLink } from "./work-completion";
import { SourceSkills } from "./skill-library";

type Actions = ReturnType<typeof actionWorkspace>;
type Documents = ReturnType<typeof documentWorkspace>;
const dateTime = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short",
  timeZone: "Australia/Sydney" });
const dueDateFormat = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeZone: "UTC" });
const actionViews = [
  { id: "open", label: "Open" },
  { id: "mine", label: "Assigned to me" },
  { id: "overdue", label: "Overdue" },
  { id: "done", label: "Completed" },
] as const;

function ActionCard({ domainId, item, people, canManage, overdue, focused = false, onSaved }: { domainId: string;
  item: Actions["actions"][number]; people: Actions["people"]; canManage: boolean; overdue: boolean; focused?: boolean;
  onSaved: (message: string) => void }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [assignment, setAssignment] = useState({ id: item.assigneeId, revision: item.revision });
  const assigneeId = assignment.revision === item.revision ? assignment.id : item.assigneeId;
  const [error, setError] = useState("");
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  const [pending, start] = useTransition();
  function change(operation: "complete" | "reopen" | "assign") {
    setError("");
    start(async () => {
      const result = await teamMutation(domainId, "change-action", { id: item.id,
        expectedRevision: item.revision, operation, note, assigneeId: operation === "assign" ? assigneeId : null });
      if (result.error) { setError(result.error); return; }
      setNote("");
      onSaved(operation === "complete" ? `Completed ${item.title}.` : operation === "reopen" ?
        `Reopened ${item.title}.` : `Reassigned ${item.title}.`);
      router.refresh();
    });
  }
  return <article id={`action-${item.id}`} tabIndex={-1} className="panel content-panel team-item">
    <div className="team-item-head"><div>{!focused && <h3>{item.title}</h3>}<p className="muted">
      {item.isMine ? "Assigned to you" : item.assigneeName} · {item.dueDate ?
        <time dateTime={item.dueDate}>{dueDateFormat.format(new Date(`${item.dueDate}T00:00:00Z`))}</time> : "No due date"}
    </p></div>
      <span className="team-status" data-overdue={overdue}>{item.status === "done" ? "Completed" : overdue ? "Overdue" : "Open"}</span></div>
    {item.details && <p>{item.details}</p>}
    {item.status === "open" && (item.canComplete || canManage) && <div className="team-item-controls">
      {canManage && <label>Assignee<select value={assigneeId} disabled={pending}
        onChange={(event) => setAssignment({ id: event.target.value, revision: item.revision })}>
        {!people.some((person) => person.id === item.assigneeId) && <option value={item.assigneeId} disabled>{item.assigneeName} (former member)</option>}
        {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>}
      <label>{canManage ? "Note or completion evidence" : "Completion evidence"}<textarea value={note} maxLength={2000} disabled={pending}
        onChange={(event) => setNote(event.target.value)} placeholder="What was done? Include a reference if you have one." />
        {focused && item.canComplete && <small className="muted">Use at least 5 characters to describe what was done.</small>}</label>
      <div className="button-group">{canManage && assigneeId !== item.assigneeId && <button type="button" className="button button-secondary"
        disabled={pending} onClick={() => change("assign")}>Assign</button>}
        {item.canComplete && <button type="button" className="button button-primary" disabled={pending || note.trim().length < 5}
          onClick={() => change("complete")}>Complete action</button>}</div></div>}
    {item.status === "done" && canManage && <button type="button" className="button button-secondary" disabled={pending}
      onClick={() => change("reopen")}>Reopen action</button>}
    {error && <p className="form-error" role="alert" ref={errorRef} tabIndex={-1}>{error}</p>}
    <details className="team-history"><summary>History · {item.events.length}</summary><ol>
      {item.events.map((event, index) => <li key={index}><strong>{event.kind === "created" ? "Created" :
        event.kind === "assigned" ? "Assigned" : event.kind === "completed" ? "Completed" : "Reopened"}</strong>
        <small>{event.actorName} · {dateTime.format(new Date(event.createdAt))}{event.assigneeName &&
          event.kind === "assigned" ? ` · ${event.assigneeName}` : ""}</small>{event.note && <p>{event.note}</p>}</li>)}</ol></details>
  </article>;
}

export function TeamActionDetail({ domainId, detail, back }: { domainId: string; detail: Actions; back: CompletionLink }) {
  const [message, setMessage] = useState("");
  const item = detail.actions[0];
  const completion = item.status === "done" ? item.events.findLast((event) => event.kind === "completed") : undefined;
  return <div className="team-focused-work stack">
    {item.status === "done" ? <WorkCompletion title="Action completed" back={back}
      detail={completion ? `Recorded by ${completion.actorName} · ${dateTime.format(new Date(completion.createdAt))}` : undefined} /> :
      message && <p className="notice success" role="status">{message}</p>}
    <ActionCard focused domainId={domainId} item={item} people={detail.people} canManage={detail.domain.canManage}
      overdue={item.status === "open" && item.dueDate !== null && item.dueDate < detail.today} onSaved={setMessage} />
  </div>;
}

export function ActionTracker({ domainId, detail, navigation, workOrigin }: {
  domainId: string; detail: Actions; navigation: ToolContext; workOrigin?: WorkOrigin;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [assigneeId, setAssigneeId] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<{ id: string; message: string } | null>(null);
  const [view, setView] = useState<(typeof actionViews)[number]["id"]>("open");
  const [query, setQuery] = useState("");
  const [pending, start] = useTransition();
  const createPanel = useRef<HTMLDetailsElement>(null);
  const matches = catalogSearch(query);
  const isOverdue = (item: Actions["actions"][number]) =>
    item.status === "open" && item.dueDate !== null && item.dueDate < detail.today;
  const visible = detail.actions.filter((item) => matches(item.title, item.details, item.assigneeName) &&
    (view === "done" ? item.status === "done" :
      item.status === "open" && (view !== "mine" || item.isMine) && (view !== "overdue" || isOverdue(item))));
  function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setSaved(null);
    start(async () => {
      const result = await teamMutation(domainId, "create-action", { title, details, assigneeId,
        dueDate: dueDate || null });
      if (!result.createdId) { setError(result.error || "Could not assign this action."); return; }
      setTitle(""); setDetails(""); setDueDate(""); setAssigneeId("");
      setQuery(""); setView("open"); setSaved({ id: result.createdId, message: "Action assigned." });
      if (createPanel.current) createPanel.current.open = false;
      router.refresh();
    });
  }
  return <div className="team-workspace">
    <details className="panel content-panel team-create" open={!detail.actions.length} ref={createPanel}>
      <summary>New action</summary>
      <p className="muted">Department members can see actions and their history.</p>
      <form className="agent-form" onSubmit={create}><label>What needs doing?<input required minLength={2} maxLength={160}
        value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>Details<textarea maxLength={2000} value={details} onChange={(event) => setDetails(event.target.value)} /></label>
        <div className="agent-fields"><label>Assign to<select required value={assigneeId}
          onChange={(event) => setAssigneeId(event.target.value)}><option value="">Choose an assignee</option>{detail.people.map((person) =>
            <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
          <label>Due date<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="button button-primary" disabled={pending || !assigneeId}>{pending ? "Adding…" : "Assign action"}</button></form>
    </details>
    <section aria-labelledby="team-actions-heading"><div className="team-action-toolbar">
      <h2 id="team-actions-heading">Actions <span className="team-count">{visible.length}</span></h2>
      <input type="search" aria-label="Search actions" value={query} maxLength={100}
        onChange={(event) => setQuery(event.target.value)} placeholder="Search title, details, or assignee" />
    </div>
      <div className="workspace-views team-action-views" role="group" aria-label="Filter actions">
        {actionViews.map(({ id, label }) => <button type="button" key={id} aria-pressed={view === id}
          onClick={() => { setView(id); setSaved(null); }}>{label}</button>)}
      </div>
      {saved && <p className="notice" role="status">{saved.message}{" "}
        <Link className="text-link" href={withWorkOrigin(withToolContext(teamActionHref(domainId, saved.id), navigation), workOrigin)}>View action</Link></p>}
      {visible.length ? <div className="team-items">{visible.map((item) =>
        <ActionCard key={item.id} domainId={domainId} item={item} people={detail.people}
          canManage={detail.domain.canManage} overdue={isOverdue(item)}
          onSaved={(message) => setSaved({ id: item.id, message })} />)}</div> :
        <p className="muted team-list-empty" role="status">{detail.actions.length ? "No actions match this view." : "No actions yet."}</p>}
      </section>
  </div>;
}

type RegistrySuggestion = { title: string | null; referenceCode: string | null; category: string | null;
  reviewDueDate: string | null; description: string | null; question: string | null };

function DocumentUpload({ domainId, documentId, expectedVersion, title, owners, registryMode, aiAvailable, onSaved }: { domainId: string;
  documentId: string | null; expectedVersion: number | null; title: string; owners?: Documents["owners"];
  registryMode?: boolean; aiAvailable?: boolean; onSaved: (id: string) => void }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(title);
  const [file, setFile] = useState<File | null>(null);
  const [referenceCode, setReferenceCode] = useState("");
  const [category, setCategory] = useState("");
  const [ownerId, setOwnerId] = useState("");
  const [reviewDueDate, setReviewDueDate] = useState("");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [suggestion, setSuggestion] = useState<RegistrySuggestion | null>(null);
  async function suggest() {
    if (!file) return;
    setError(""); setSuggestion(null); setSuggesting(true);
    try {
      const form = new FormData(); form.append("file", file);
      const response = await fetch(`/api/team-documents/${domainId}/suggest`, { method: "POST", body: form });
      const result = await response.json() as { suggestion?: RegistrySuggestion; error?: string };
      if (!response.ok || !result.suggestion) { setError(result.error || "Could not suggest details."); return; }
      setSuggestion(result.suggestion);
    } catch { setError("AI is unavailable. Your file and details are still here."); }
    finally { setSuggesting(false); }
  }
  function applySuggestion() {
    if (!suggestion) return;
    if (suggestion.title) setName(suggestion.title);
    if (suggestion.referenceCode) setReferenceCode(suggestion.referenceCode);
    if (suggestion.category) setCategory(suggestion.category);
    if (suggestion.reviewDueDate) setReviewDueDate(suggestion.reviewDueDate);
    if (suggestion.description) setDescription(suggestion.description);
    setSuggestion(null);
  }
  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!file) return;
    setError("");
    if (file.size > 5 * 1024 * 1024) { setError("Choose a file under 5 MB."); return; }
    setPending(true);
    try {
      const form = new FormData(); form.append("file", file); form.append("title", name);
      if (!documentId && registryMode) {
        form.append("referenceCode", referenceCode); form.append("category", category);
        form.append("ownerId", ownerId); form.append("reviewDueDate", reviewDueDate);
        form.append("description", description);
      }
      if (documentId) form.append("documentId", documentId);
      if (expectedVersion) form.append("expectedVersion", String(expectedVersion));
      const response = await fetch(`/api/team-documents/${domainId}/upload`, { method: "POST", body: form });
      const result = await response.json() as { id?: string; error?: string };
      if (!response.ok || result.error || !result.id) { setError(result.error || "Upload failed."); return; }
      setFile(null); setSuggestion(null); if (fileInput.current) fileInput.current.value = "";
      onSaved(result.id);
    } catch { setError("Upload failed. Your file selection is still here."); }
    finally { setPending(false); }
  }
  return <form className="agent-form" onSubmit={upload}>
    {!documentId && <label>Document title<input required minLength={2} maxLength={160} value={name}
      onChange={(event) => setName(event.target.value)} placeholder="e.g. Project plan" /></label>}
    {!documentId && registryMode && <><div className="agent-fields">
      <label>Reference<input maxLength={60} value={referenceCode} onChange={(event) => setReferenceCode(event.target.value)}
        placeholder="e.g. OPS-001" /></label>
      <label>Category<input maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)}
        placeholder="e.g. Policy" /></label></div>
      <div className="agent-fields"><label>Owner<select value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
        <option value="">No owner</option>{owners?.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
      </select></label><label>Review date<input type="date" value={reviewDueDate}
        onInput={(event) => setReviewDueDate(event.currentTarget.value)}
        onChange={(event) => setReviewDueDate(event.target.value)} /></label></div>
      <label>Description<textarea maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></label></>}
    <label>Choose a file<input ref={fileInput} type="file" accept=".pdf,.docx,.xlsx,.csv,.txt"
      onChange={(event) => { setFile(event.target.files?.[0] || null); setError(""); setSuggestion(null); }} /></label>
    {file && <p className="field-hint">{file.name} · {(file.size / 1024).toFixed(0)} KB</p>}
    {!documentId && registryMode && aiAvailable && <button type="button" className="button button-secondary"
      disabled={!file || suggesting || pending} onClick={suggest}>{suggesting ? "Reading file…" : "Suggest details with AI"}</button>}
    {suggestion && <div className="notice registry-suggestion" role="status"><strong>Suggested details</strong>
      <p>{[suggestion.title, suggestion.referenceCode, suggestion.category, suggestion.reviewDueDate,
        suggestion.description].filter(Boolean).join(" · ") || "No clear details found."}</p>
      {suggestion.question && <p>{suggestion.question}</p>}
      <button type="button" className="button button-secondary" onClick={applySuggestion}>Use these details</button>
      <p className="field-hint">Review and edit the fields before registering the document.</p></div>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <button className="button button-primary" disabled={pending || !file || name.trim().length < 2}>
      {pending ? "Uploading…" : documentId ? "Upload new version" : registryMode ? "Register document" : "Add for review"}</button>
  </form>;
}

function RegistryDetails({ domainId, detail, onConfirmed, focused, hideCheck }: {
  domainId: string; detail: Documents; onConfirmed: (date: string) => void; focused: boolean; hideCheck: boolean;
}) {
  const selected = detail.selected!;
  const router = useRouter();
  const [title, setTitle] = useState(selected.title);
  const [referenceCode, setReferenceCode] = useState(selected.referenceCode);
  const [category, setCategory] = useState(selected.category);
  const [ownerId, setOwnerId] = useState(selected.ownerId || "");
  const [reviewDueDate, setReviewDueDate] = useState(selected.reviewDueDate || "");
  const [nextReviewDueDate, setNextReviewDueDate] = useState("");
  const [reviewNote, setReviewNote] = useState("");
  const [description, setDescription] = useState(selected.description);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  function change(archive?: boolean) {
    setError("");
    start(async () => {
      const result = await teamMutation(domainId, archive === undefined ? "document-metadata" : "document-archive",
        archive === undefined ? { documentId: selected.id, expectedRevision: selected.metadataRevision,
          title, referenceCode, category, ownerId: ownerId || null, reviewDueDate: reviewDueDate || null, description } :
          { documentId: selected.id, expectedRevision: selected.metadataRevision, archive });
      if (result.error) { setError(result.error); return; }
      router.refresh();
    });
  }
  function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError("");
    start(async () => {
      const result = await teamMutation(domainId, "confirm-document", { documentId: selected.id,
        expectedRevision: selected.metadataRevision, expectedVersion: selected.currentVersion,
        nextReviewDueDate, note: reviewNote });
      if (result.error) { setError(result.error); return; }
      onConfirmed(nextReviewDueDate);
      router.refresh();
    });
  }
  const check = selected.canConfirmCurrent && !hideCheck && <form id="confirm-document" tabIndex={-1} className="agent-form registry-confirm" onSubmit={confirm}>
    <h3>Review current document</h3><p className="muted">Confirm version {selected.currentVersion} is still current. This records your review and sets the next date.</p>
    <label>Review note<textarea required minLength={5} maxLength={1000} value={reviewNote}
      onChange={(event) => setReviewNote(event.target.value)} placeholder="What did you check?" /></label>
    <label>Next review date<input required type="date" min={detail.today} value={nextReviewDueDate}
      onInput={(event) => setNextReviewDueDate(event.currentTarget.value)}
      onChange={(event) => setNextReviewDueDate(event.target.value)} /></label>
    <button className="button button-primary" disabled={pending || reviewNote.trim().length < 5 ||
      nextReviewDueDate <= detail.today}>Confirm current</button></form>;
  return <div className="registry-details">
    {focused && check}
    <h3>Registry details</h3>
    {selected.canEditMetadata && !selected.archivedAt ? <form className="agent-form" onSubmit={(event) => {
      event.preventDefault(); change(); }}><label>Title<input required minLength={2} maxLength={160} value={title}
        onChange={(event) => setTitle(event.target.value)} /></label><div className="agent-fields">
        <label>Reference<input maxLength={60} value={referenceCode} onChange={(event) => setReferenceCode(event.target.value)} /></label>
        <label>Category<input maxLength={80} value={category} onChange={(event) => setCategory(event.target.value)} /></label></div>
        <div className="agent-fields"><label>Owner<select value={ownerId} onChange={(event) => setOwnerId(event.target.value)}>
          <option value="">No owner</option>{detail.owners.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select></label><label>Review date<input type="date" value={reviewDueDate}
          onInput={(event) => setReviewDueDate(event.currentTarget.value)}
          onChange={(event) => setReviewDueDate(event.target.value)} /></label></div>
        <label>Description<textarea maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
        <button className="button button-secondary" disabled={pending}>Save details</button></form> :
      <dl className="registry-facts"><div><dt>Reference</dt><dd>{selected.referenceCode || "—"}</dd></div>
        <div><dt>Category</dt><dd>{selected.category || "—"}</dd></div>
        <div><dt>Owner</dt><dd>{selected.ownerName || "—"}</dd></div>
        <div><dt>Review date</dt><dd>{selected.reviewDueDate || "—"}</dd></div>
        {selected.description && <div><dt>Description</dt><dd>{selected.description}</dd></div>}</dl>}
    {detail.domain.canManage && <button type="button" className="button button-secondary" disabled={pending ||
      !selected.archivedAt && selected.status === "pending"} onClick={() => change(!selected.archivedAt)}>
      {selected.archivedAt ? "Restore document" : "Archive document"}</button>}
    {detail.domain.canManage && !selected.archivedAt && selected.status === "pending" &&
      <p className="field-hint">Approve or return this version before archiving.</p>}
    {!focused && check}
    {error && <p className="form-error" role="alert">{error}</p>}
    {selected.events.length > 0 && <details className="team-history"><summary>Registry history · {selected.events.length}</summary>
      <ol>{selected.events.map((event, index) => <li key={index}><strong>{event.kind === "updated" ? "Details updated" :
        event.kind === "archived" ? "Archived" : "Restored"}</strong><small>{event.actorName} · {dateTime.format(new Date(event.createdAt))}</small></li>)}</ol>
    </details>}
    {selected.checks.length > 0 && <details className="team-history"><summary>Current checks · {selected.checks.length}</summary>
      <ol>{selected.checks.map((item, index) => <li key={index}><strong>Version {item.version} confirmed current</strong>
        <small>{item.actorName} · {dateTime.format(new Date(item.createdAt))} · next review {item.nextReviewDueDate}</small>
        <p>{item.note}</p></li>)}</ol></details>}</div>;
}

export function DocumentReview({ domainId, detail, navigation, workOrigin, completionBack, registryMode = false, aiAvailable = false }: {
  domainId: string; detail: Documents; navigation: ToolContext; workOrigin?: WorkOrigin;
  completionBack?: CompletionLink; registryMode?: boolean; aiAvailable?: boolean;
}) {
  const router = useRouter();
  const selected = detail.selected;
  const view = registryMode ? "registry" : "documents";
  const { query = "", filter = "active" } = detail.listOptions ?? {};
  const base = `/team/${domainId}`;
  const listParams = new URLSearchParams({ status: filter });
  if (query) listParams.set("q", query);
  const clearParams = new URLSearchParams({ view, status: "active" });
  if (selected) clearParams.set("document", selected.id);
  const documentHref = (id: string) => {
    const params = new URLSearchParams({ view, document: id, status: filter });
    if (query) params.set("q", query);
    return withWorkOrigin(withToolContext(`${base}?${params}#document-details`, navigation), workOrigin);
  };
  const current = selected?.versions[0];
  const previous = selected?.versions[1];
  const [comment, setComment] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [completion, setCompletion] = useState<{ kind: "check" | "review"; title: string; detail?: string } | null>(null);
  const [pending, start] = useTransition();
  const canReview = detail.domain.canManage && !selected?.archivedAt && current?.status === "pending";
  const focused = Boolean(completionBack && selected);
  const reviewingOutsideList = !focused && selected && !detail.documents.some(({ id }) => id === selected.id);
  const registryDetails = registryMode && selected && <RegistryDetails key={`${selected.id}:${selected.metadataRevision}`}
    domainId={domainId} detail={detail} focused={focused} hideCheck={focused && completion?.kind === "check"}
    onConfirmed={(date) => setCompletion({ kind: "check", title: "Document confirmed current",
      detail: `Next review ${dueDateFormat.format(new Date(`${date}T00:00:00Z`))}.` })} />;
  function mutate(operation: "comment" | "review-document", decision?: "approved" | "returned") {
    if (!selected || !current) return;
    setError(""); setMessage("");
    start(async () => {
      const result = await teamMutation(domainId, operation, operation === "comment" ?
        { documentId: selected.id, version: current.version, text: comment } :
        { documentId: selected.id, version: current.version, decision, note });
      if (result.error) { setError(result.error); return; }
      if (operation === "comment") { setComment(""); setMessage("Comment added."); }
      else { setNote(""); setCompletion({ kind: "review", title: decision === "approved" ? "Version approved" : "Version returned with feedback" }); }
      router.refresh();
    });
  }
  return <div className="team-workspace">
    {!focused && <details className="panel content-panel team-create" open={!detail.documentCount}>
      <summary>{registryMode ? "Register a document" : "Add a document"}</summary>
      <p className="muted">PDF, Word, Excel, CSV, and text files up to 5 MB. Department members can read files and comments.</p>
      <DocumentUpload domainId={domainId} documentId={null} expectedVersion={null} title=""
        registryMode={registryMode} owners={detail.owners} aiAvailable={aiAvailable}
        onSaved={(id) => { router.push(documentHref(id)); router.refresh(); }} />
    </details>}
    <div className={`team-document-grid${focused ? " team-focused-work" : ""}`}>
      {!focused && <section id="document-list" tabIndex={-1} className="panel content-panel">
      <div className="team-item-head"><h2>Documents <span className="team-count">{detail.documents.length}</span></h2>
      {registryMode && <a className="text-link" href={`/api/team-documents/${domainId}/registry?${listParams}`}>Export CSV</a>}</div>
      <Form action={base} role="search" aria-label="Find documents" className="registry-filters">
        <input type="hidden" name="view" value={view} />
        {selected && <input type="hidden" name="document" value={selected.id} />}
        {Object.entries({ ...navigation, ...workOrigin }).map(([name, value]) => value &&
          <input key={name} type="hidden" name={name} value={value} />)}
        <label>Search documents<input key={query} type="search" name="q" defaultValue={query} maxLength={100}
          placeholder={registryMode ? "Title, reference, category, owner" : "Document title or file name"} /></label>
        <label>Status<select key={filter} name="status" defaultValue={filter}>
          {documentFilters.filter((entry) => registryMode || !("registryOnly" in entry)).map(({ id, label }) =>
            <option key={id} value={id}>{label}</option>)}</select></label>
        <div className="button-group">
          <button className="button button-secondary">Filter documents</button>
          {(query || filter !== "active") && <Link className="text-link"
            href={withWorkOrigin(withToolContext(`${base}?${clearParams}`, navigation), workOrigin)}>Clear</Link>}
        </div>
      </Form>
      {detail.documents.length ? <ul className="module-resource-list team-document-list">{detail.documents.map((item) => <li key={item.id}
        data-current={selected?.id === item.id}>
        <Link className="text-link" aria-current={selected?.id === item.id ? "page" : undefined}
          href={documentHref(item.id)}>{item.title}</Link>
        <small>{registryMode && item.referenceCode ? `${item.referenceCode} · ` : ""}Version {item.currentVersion} · {item.archivedAt ? "archived" : item.status}
          {registryMode && item.category ? ` · ${item.category}` : ""}{registryMode && item.ownerName ? ` · ${item.ownerName}` : ""}
          {registryMode && item.reviewDueDate ? ` · Review ${item.reviewDueDate}` : ""}</small>
      </li>)}</ul> : <p className="muted team-list-empty" role="status">
        {detail.documentCount ? "No documents match these filters." : "No documents yet."}</p>}</section>}
      {selected && current ? <section id="document-details" tabIndex={-1} className="panel content-panel team-document-detail">
        {!focused && <a className="text-link team-list-back" href="#document-list">← Documents</a>}
        <div className="team-item-head"><div>
        {!focused && <h2>{selected.title}</h2>}<p className="muted">Version {current.version} · {current.filename} · uploaded by {current.uploadedBy}</p></div>
        <span className="team-status">{selected.archivedAt ? "archived" : current.status}</span></div>
        {completion && <WorkCompletion title={completion.title} detail={completion.detail} back={completionBack} focus={focused} />}
        {!completion && focused && (canReview || (registryMode && selected.canConfirmCurrent)) && <nav className="team-work-shortcuts" aria-label="Document sections">
          <a className="text-link" href="#document-version">Read the version</a>
          <a className="text-link" href={canReview ? "#review-document" : "#confirm-document"}>
            {canReview ? "Record a decision" : "Confirm current"}</a>
        </nav>}
        {reviewingOutsideList && <p className="field-hint">This document is outside the current filters.</p>}
        {!focused && registryDetails}
        <p><a className="text-link" href={`/api/team-documents/${domainId}/${selected.id}/${current.version}`}>Download original</a></p>
        {current.reviewedBy && <p className="notice">{current.status === "approved" ? "Approved" : "Returned"} by {current.reviewedBy}
          {current.reviewNote ? `: ${current.reviewNote}` : "."}</p>}
        {previous && <p className="field-hint">Compare the current version with version {previous.version} below. Both remain available in history.</p>}
        <div id="document-version" tabIndex={-1} className={previous ? "team-version-compare" : ""}>
          {previous && <div><h3>Previous · v{previous.version}</h3><pre tabIndex={0} className="agent-source-text">{previous.text}</pre></div>}
          <div><h3>Current · v{current.version}</h3><pre tabIndex={0} className="agent-source-text">{current.text}</pre></div>
        </div>
        {!selected.archivedAt && <SourceSkills key={`${selected.id}:${current.version}:${view}`} aiAvailable={aiAvailable}
          context={{ filename: current.filename,
            article: selected.canDraftArticle ? { title: selected.title, topic: selected.category || detail.domain.name } : undefined,
            source: { kind: "document", toolId: registryMode ? "document-registry" : "document-review",
            domainId, documentId: selected.id, version: current.version } }} />}
        {canReview && <div id="review-document" tabIndex={-1} className="team-review-controls">
          <h3>Review this version</h3><label>Decision note<textarea value={note} maxLength={1000}
            onChange={(event) => setNote(event.target.value)} placeholder="Explain what to change if returning this version." /></label>
          <div className="button-group"><button type="button" className="button button-primary" disabled={pending}
            onClick={() => mutate("review-document", "approved")}>Approve version</button>
            <button type="button" className="button button-secondary" disabled={pending || note.trim().length < 5}
              onClick={() => mutate("review-document", "returned")}>Return for changes</button></div></div>}
        {focused && registryDetails}
        {selected.canUploadVersion && !selected.archivedAt && current.status !== "pending" && <details className="team-history"><summary>Upload a new version</summary>
          <DocumentUpload key={`${selected.id}:${current.version}`} domainId={domainId} documentId={selected.id}
            expectedVersion={current.version} title={selected.title} onSaved={() => router.refresh()} /></details>}
        <div className="team-comments"><h3>Comments</h3>{current.comments.length ? <ul className="module-resource-list">
          {current.comments.map((item, index) => <li key={index}><strong>{item.author}</strong>
            <small>{dateTime.format(new Date(item.createdAt))}</small><p>{item.text}</p></li>)}</ul> :
            <p className="muted">No comments on this version.</p>}
          {!selected.archivedAt && <><label>Add a comment<textarea value={comment} maxLength={2000} onChange={(event) => setComment(event.target.value)} /></label>
          <button type="button" className="button button-secondary" disabled={pending || comment.trim().length < 2}
            onClick={() => mutate("comment")}>Post comment</button></>}</div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {message && <p className="notice" role="status">{message}</p>}
        {selected.versions.length > 1 && <details className="team-history"><summary>Earlier versions · {selected.versions.length - 1}</summary>
          <ol>{selected.versions.slice(1).map((version) => <li key={version.version}><strong>Version {version.version} · {version.status}</strong>
            <small>{version.uploadedBy} · {dateTime.format(new Date(version.uploadedAt))}</small>
            <p><a className="text-link" href={`/api/team-documents/${domainId}/${selected.id}/${version.version}`}>Download original</a></p>
            {version.reviewNote && <p>{version.reviewNote}</p>}
            {version.comments.map((item, index) => <p key={index}>{item.author}: {item.text}</p>)}</li>)}</ol></details>}
      </section> : detail.documents.length > 0 && <p className="muted team-choose-document">Select a document to open its latest version.</p>}</div>
  </div>;
}
