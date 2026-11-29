"use client";

import Link from "next/link";
import { withDepartmentContext, type DepartmentSearch } from "@/lib/department-navigation";
import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { teamMutation } from "../../app/team/[id]/actions";
import type { actionWorkspace, documentWorkspace } from "@/lib/team-tools";

type Actions = ReturnType<typeof actionWorkspace>;
type Documents = ReturnType<typeof documentWorkspace>;
const dateTime = new Intl.DateTimeFormat("en-AU", { dateStyle: "medium", timeStyle: "short",
  timeZone: "Australia/Sydney" });

function ActionCard({ domainId, item, people, canManage }: { domainId: string;
  item: Actions["actions"][number]; people: Actions["people"]; canManage: boolean }) {
  const router = useRouter();
  const [note, setNote] = useState("");
  const [assigneeId, setAssigneeId] = useState(item.assigneeId);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  function change(operation: "complete" | "reopen" | "assign") {
    setError("");
    start(async () => {
      const result = await teamMutation(domainId, "change-action", { id: item.id,
        expectedRevision: item.revision, operation, note, assigneeId: operation === "assign" ? assigneeId : null });
      if (result.error) { setError(result.error); return; }
      setNote(""); router.refresh();
    });
  }
  return <article className="panel content-panel team-item">
    <div className="team-item-head"><div><h3>{item.title}</h3><p className="muted">{item.assigneeName} · {item.dueDate || "No due date"}</p></div>
      <span className="team-status">{item.status === "done" ? "Done" : "Open"}</span></div>
    {item.details && <p>{item.details}</p>}
    {item.status === "open" && (item.canComplete || canManage) && <div className="team-item-controls">
      {canManage && <label>Assignee<select value={assigneeId} onChange={(event) => setAssigneeId(event.target.value)}>
        {people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>}
      <label>Note or completion evidence<textarea value={note} maxLength={2000} onChange={(event) => setNote(event.target.value)}
        placeholder="What was done? Include a reference if one exists." /></label>
      <div className="button-group">{canManage && assigneeId !== item.assigneeId && <button type="button" className="button button-secondary"
        disabled={pending} onClick={() => change("assign")}>Assign</button>}
        {item.canComplete && <button type="button" className="button button-primary" disabled={pending || note.trim().length < 5}
          onClick={() => change("complete")}>Complete action</button>}</div></div>}
    {item.status === "done" && canManage && <button type="button" className="button button-secondary" disabled={pending}
      onClick={() => change("reopen")}>Reopen action</button>}
    {error && <p className="form-error" role="alert">{error}</p>}
    <details className="team-history"><summary>History · {item.events.length}</summary><ol>
      {item.events.map((event, index) => <li key={index}><strong>{event.kind === "created" ? "Created" :
        event.kind === "assigned" ? "Assigned" : event.kind === "completed" ? "Completed" : "Reopened"}</strong>
        <small>{event.actorName} · {dateTime.format(new Date(event.createdAt))}{event.assigneeName &&
          event.kind === "assigned" ? ` · ${event.assigneeName}` : ""}</small>{event.note && <p>{event.note}</p>}</li>)}</ol></details>
  </article>;
}

export function ActionTracker({ domainId, detail }: { domainId: string; detail: Actions }) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [assigneeId, setAssigneeId] = useState(detail.people[0]?.id || "");
  const [dueDate, setDueDate] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, start] = useTransition();
  function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setError(""); setMessage("");
    start(async () => {
      const result = await teamMutation(domainId, "create-action", { title, details, assigneeId,
        dueDate: dueDate || null });
      if (result.error) { setError(result.error); return; }
      setTitle(""); setDetails(""); setDueDate(""); setMessage("Action assigned."); router.refresh();
    });
  }
  return <div className="team-workspace">
    <section className="panel content-panel"><h2>New action</h2>
      <p className="muted">Department members can see these actions. The assignee or a department admin can record completion.</p>
      <form className="agent-form" onSubmit={create}><label>What needs doing?<input required minLength={2} maxLength={160}
        value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label>Details<textarea maxLength={2000} value={details} onChange={(event) => setDetails(event.target.value)} /></label>
        <div className="agent-fields"><label>Assign to<select required value={assigneeId}
          onChange={(event) => setAssigneeId(event.target.value)}>{detail.people.map((person) =>
            <option key={person.id} value={person.id}>{person.name}</option>)}</select></label>
          <label>Due date<input type="date" value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label></div>
        {error && <p className="form-error" role="alert">{error}</p>}
        {message && <p className="notice" role="status">{message}</p>}
        <button className="button button-primary" disabled={pending || !assigneeId}>{pending ? "Adding…" : "Assign action"}</button></form>
    </section>
    <section aria-labelledby="team-actions-heading"><h2 id="team-actions-heading">Actions <span className="team-count">{detail.actions.length}</span></h2>
      {detail.actions.length ? <div className="team-items">{detail.actions.map((item) =>
        <ActionCard key={item.id} domainId={domainId} item={item} people={detail.people}
          canManage={detail.domain.canManage} />)}</div> :
        <p className="muted">No actions yet. Assign one above to start tracking work.</p>}</section>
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

function RegistryDetails({ domainId, detail }: { domainId: string; detail: Documents }) {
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
      router.refresh();
    });
  }
  return <div className="registry-details"><h3>Registry details</h3>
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
    {selected.canConfirmCurrent && <form className="agent-form registry-confirm" onSubmit={confirm}>
      <h3>Review current document</h3><p className="muted">Confirm version {selected.currentVersion} is still current. This records your review and sets the next date.</p>
      <label>Review note<textarea required minLength={5} maxLength={1000} value={reviewNote}
        onChange={(event) => setReviewNote(event.target.value)} placeholder="What did you check?" /></label>
      <label>Next review date<input required type="date" min={detail.today} value={nextReviewDueDate}
        onInput={(event) => setNextReviewDueDate(event.currentTarget.value)}
        onChange={(event) => setNextReviewDueDate(event.target.value)} /></label>
      <button className="button button-primary" disabled={pending || reviewNote.trim().length < 5 ||
        nextReviewDueDate <= detail.today}>Confirm current</button></form>}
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

export function DocumentReview({ domainId, detail, departmentContext, registryMode = false, aiAvailable = false }: {
  domainId: string; detail: Documents; departmentContext: DepartmentSearch; registryMode?: boolean; aiAvailable?: boolean;
}) {
  const router = useRouter();
  const selected = detail.selected;
  const view = registryMode ? "registry" : "documents";
  const documentHref = (id: string) => withDepartmentContext(`/team/${domainId}?view=${view}&document=${id}`, departmentContext);
  const current = selected?.versions[0];
  const previous = selected?.versions[1];
  const [comment, setComment] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState(selected?.archivedAt ? "archived" : "active");
  const [pending, start] = useTransition();
  const visible = detail.documents.filter((item) => {
    if (registryMode && filter === "active" && item.archivedAt) return false;
    if (registryMode && filter === "archived" && !item.archivedAt) return false;
    if (registryMode && filter === "overdue" && (item.archivedAt || !item.reviewDueDate ||
      item.reviewDueDate >= detail.today)) return false;
    if (registryMode && filter === "due" && (item.archivedAt || !item.reviewDueDate ||
      item.reviewDueDate < detail.today || item.reviewDueDate > detail.dueSoonThrough)) return false;
    if (registryMode && ["pending", "approved", "returned"].includes(filter) && item.status !== filter) return false;
    const term = search.trim().toLocaleLowerCase();
    return !registryMode || !term || [item.title, item.referenceCode, item.category, item.ownerName || "", item.description]
      .some((value) => value.toLocaleLowerCase().includes(term));
  });
  function mutate(operation: "comment" | "review-document", decision?: "approved" | "returned") {
    if (!selected || !current) return;
    setError(""); setMessage("");
    start(async () => {
      const result = await teamMutation(domainId, operation, operation === "comment" ?
        { documentId: selected.id, version: current.version, text: comment } :
        { documentId: selected.id, version: current.version, decision, note });
      if (result.error) { setError(result.error); return; }
      if (operation === "comment") setComment(""); else setNote("");
      setMessage(operation === "comment" ? "Comment added." : decision === "approved" ?
        "Version approved." : "Version returned with feedback.");
      router.refresh();
    });
  }
  return <div className="team-workspace">
    <section className="panel content-panel"><h2>{registryMode ? "Register a document" : "Add a document"}</h2>
      <p className="muted">Department members can read files and comments. A department admin approves or returns each version. PDF, Word, Excel, CSV, and text files up to 5 MB are supported.</p>
      <DocumentUpload domainId={domainId} documentId={null} expectedVersion={null} title=""
        registryMode={registryMode} owners={detail.owners} aiAvailable={aiAvailable}
        onSaved={(id) => { router.push(documentHref(id)); router.refresh(); }} />
    </section>
    <div className="team-document-grid"><section className="panel content-panel"><div className="team-item-head"><h2>Documents <span className="team-count">{detail.documents.length}</span></h2>
      {registryMode && <a className="text-link" href={`/api/team-documents/${domainId}/registry`}>Export CSV</a>}</div>
      {registryMode && <div className="registry-filters"><label>Search documents<input type="search" value={search}
        onChange={(event) => setSearch(event.target.value)} placeholder="Title, reference, category, owner" /></label>
        <label>Show<select value={filter} onChange={(event) => setFilter(event.target.value)}><option value="active">Active</option>
          <option value="overdue">Overdue</option><option value="due">Due soon</option>
          <option value="pending">Pending review</option><option value="approved">Approved</option>
          <option value="returned">Returned</option><option value="archived">Archived</option>
          <option value="all">All</option></select></label></div>}
      {visible.length ? <ul className="module-resource-list">{visible.map((item) => <li key={item.id}>
        <Link className="text-link" aria-current={selected?.id === item.id ? "true" : undefined}
          href={documentHref(item.id)}>{item.title}</Link>
        <small>{registryMode && item.referenceCode ? `${item.referenceCode} · ` : ""}Version {item.currentVersion} · {item.archivedAt ? "archived" : item.status}
          {registryMode && item.category ? ` · ${item.category}` : ""}{registryMode && item.ownerName ? ` · ${item.ownerName}` : ""}
          {registryMode && item.reviewDueDate ? ` · Review ${item.reviewDueDate}` : ""}</small>
      </li>)}</ul> : <p className="muted">{detail.documents.length ? "No documents match these filters." :
        registryMode ? "No documents yet. Register one above." : "No documents yet. Add one above for review."}</p>}</section>
      {selected && current && <section className="panel content-panel team-document-detail"><div className="team-item-head"><div>
        <h2>{selected.title}</h2><p className="muted">Version {current.version} · {current.filename} · uploaded by {current.uploadedBy}</p></div>
        <span className="team-status">{selected.archivedAt ? "archived" : current.status}</span></div>
        {registryMode && <RegistryDetails key={`${selected.id}:${selected.metadataRevision}`} domainId={domainId} detail={detail} />}
        <p><a className="text-link" href={`/api/team-documents/${domainId}/${selected.id}/${current.version}`}>Download original</a></p>
        {current.reviewedBy && <p className="notice">{current.status === "approved" ? "Approved" : "Returned"} by {current.reviewedBy}
          {current.reviewNote ? `: ${current.reviewNote}` : "."}</p>}
        {previous && <p className="field-hint">Compare the current version with version {previous.version} below. Both remain available in history.</p>}
        <div className={previous ? "team-version-compare" : ""}>
          {previous && <div><h3>Previous · v{previous.version}</h3><pre tabIndex={0} className="agent-source-text">{previous.text}</pre></div>}
          <div><h3>Current · v{current.version}</h3><pre tabIndex={0} className="agent-source-text">{current.text}</pre></div>
        </div>
        {detail.domain.canManage && !selected.archivedAt && current.status === "pending" && <div className="team-review-controls">
          <h3>Review this version</h3><label>Decision note<textarea value={note} maxLength={1000}
            onChange={(event) => setNote(event.target.value)} placeholder="Explain what to change if returning this version." /></label>
          <div className="button-group"><button type="button" className="button button-primary" disabled={pending}
            onClick={() => mutate("review-document", "approved")}>Approve version</button>
            <button type="button" className="button button-secondary" disabled={pending || note.trim().length < 5}
              onClick={() => mutate("review-document", "returned")}>Return for changes</button></div></div>}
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
      </section>}</div>
  </div>;
}
