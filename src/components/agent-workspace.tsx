"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addManualObligation, approveAgentObligations, resolveAgentProposal, saveContractAgent } from "../../app/actions";
import { agentSkill } from "@/lib/agent-skills";
import { agentTemplate } from "@/lib/agent-templates";
import { documentTools } from "@/lib/document-tools";
import type { agentDetail, ObligationInput } from "@/lib/agents";
import { AgentResourceAttachments } from "./agent-resource-attachments";
import { AgentSourcePreview, type AgentSource } from "./agent-source-preview";
import type { agentResourceCatalog } from "@/lib/resource-links";

const timestamp = new Intl.DateTimeFormat("en-AU", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Australia/Sydney",
});

function formatTimestamp(value: string) { return timestamp.format(new Date(value)); }

type Agent = ReturnType<typeof agentDetail>;
type SavedObligation = { id: string; sourceId: string; title: string; details: string; dueDate: string | null;
  owner: string | null; evidence: string; approvedBy: string; approvedAt: string };

function ReviewRun({ agentId, run, sourceName, canManage, onFindQuote, onDecision }: {
  agentId: string; run: Agent["runs"][number]; sourceName: string; canManage: boolean;
  onFindQuote: (quote: string) => void;
  onDecision: (message: string) => void;
}) {
  const router = useRouter();
  const [items, setItems] = useState(run.proposal.map((item, index) => ({ index, item })));
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  function update(index: number, key: keyof ObligationInput, value: string) {
    setItems((current) => current.map((entry) => entry.index === index ?
      { ...entry, item: { ...entry.item, [key]: key === "dueDate" || key === "owner" ? value || null : value } } : entry));
  }
  function approve() {
    setError("");
    start(async () => {
      const result = await approveAgentObligations(agentId, run.id, items.map(({ item }) => item));
      if (result.error) { setError(result.error); return; }
      onDecision(`${items.length} ${items.length === 1 ? "obligation" : "obligations"} approved and saved.`);
      router.refresh();
    });
  }
  function resolve(outcome: "returned" | "rejected") {
    setError("");
    start(async () => {
      const result = await resolveAgentProposal(agentId, run.id, outcome, reason);
      if (result.error) { setError(result.error); return; }
      onDecision(outcome === "returned" ? "Proposal returned for changes." : "Proposal rejected.");
      router.refresh();
    });
  }
  return <article className="agent-proposal">
    <div className="agent-proposal-head"><div><h3>{items.length} proposed {items.length === 1 ? "obligation" : "obligations"}</h3>
      <p className="muted">{run.origin === "ai" ? "AI suggestion" : "Manual entry"} from {sourceName}</p>
      {run.skill_id && run.skill_version && <p className="field-hint">{agentSkill(run.skill_id)?.name ?? "Extraction skill"} · v{run.skill_version}</p>}
    </div></div>
    {items.map(({ item, index }, position) => <div className="agent-obligation-edit" key={index}>
      {canManage ? <>
        <span className="agent-item-number">Obligation {position + 1}</span>
        <label>Title<input value={item.title} maxLength={180} onChange={(event) => update(index, "title", event.target.value)} /></label>
        <label>Details<textarea value={item.details} maxLength={2000} onChange={(event) => update(index, "details", event.target.value)} /></label>
        <div className="agent-fields"><label>Due date<input type="date" value={item.dueDate || ""} onChange={(event) => update(index, "dueDate", event.target.value)} /></label>
          <label>Owner named in source<input value={item.owner || ""} maxLength={160} onChange={(event) => update(index, "owner", event.target.value)} /></label></div>
        <label>Exact source quote<textarea value={item.evidence} maxLength={700} onChange={(event) => update(index, "evidence", event.target.value)} /></label>
        {items.length > 1 && <button type="button" className="text-link agent-inline-action" onClick={() =>
          setItems((current) => current.filter((entry) => entry.index !== index))}>Remove this obligation</button>}
      </> : <><strong>{item.title}</strong><p>{item.details}</p>
        <small>{item.dueDate || "No stated due date"} · {item.owner || "No stated owner"}</small>
        <blockquote>{item.evidence}</blockquote></>}
      <button type="button" className="text-link agent-inline-action" disabled={!item.evidence.trim()}
        onClick={() => onFindQuote(item.evidence.trim())}>Find quote in source</button>
      {run.ownerChecks && <p className="field-hint" role="status">Organisation chart check: {item.owner !== run.ownerChecks[index]?.owner ?
        "The owner was edited after this check. Review the new name manually." :
        !item.owner ? "No owner was named in the source." :
          run.ownerChecks[index].matches.length === 0 ? "No exact Employee list match. Review the name before approval." :
            run.ownerChecks[index].matches.length > 1 ? "More than one person has this name. Confirm the owner before approval." :
              `${run.ownerChecks[index].matches[0].name} · ${run.ownerChecks[index].matches[0].jobTitle || "No title"} · ${run.ownerChecks[index].matches[0].department || "No team"}. Exact name match; confirm it is the person named in the source.`}</p>}
    </div>)}
    {canManage ? <div className="agent-approval"><p>Approval saves these records to Obligations for people in this department. Source quotes must match the uploaded file.</p>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button type="button" className="button button-primary" disabled={pending} onClick={approve}>
        {pending ? "Saving…" : `Approve and save ${items.length}`}</button>
      <details className="agent-review-alternative"><summary>Return or reject this proposal</summary><label>Reason for returning or rejecting<textarea value={reason} minLength={5} maxLength={1000}
        onChange={(event) => setReason(event.target.value)} placeholder="Tell the contributor what needs to change, or why this should not be saved." /></label>
        <div className="button-group"><button type="button" className="button button-secondary" disabled={pending || reason.trim().length < 5}
          onClick={() => resolve("returned")}>Return for changes</button>
          <button type="button" className="button button-secondary" disabled={pending || reason.trim().length < 5}
            onClick={() => resolve("rejected")}>Reject proposal</button></div>
        <p className="field-hint">Returning asks for a new proposal. Rejecting closes this one. The source file remains available.</p></details></div> :
      <p className="field-hint">Waiting for a department admin to review and save this proposal.</p>}
  </article>;
}

const views = [
  { id: "run", label: "Run", anchor: "agent-upload" },
  { id: "review", label: "Review", anchor: "agent-review" },
  { id: "records", label: "Records", anchor: "agent-output" },
  { id: "settings", label: "Settings", anchor: "agent-config" },
] as const;
type View = typeof views[number]["id"];

const emptyProposal: ObligationInput = { title: "", details: "", owner: null, dueDate: null, evidence: "" };

function viewFromHash(hash: string) {
  if (hash === "#agent-source" || hash === "#agent-propose") return "run";
  return views.find((view) => `#${view.anchor}` === hash)?.id ?? null;
}

export function AgentWorkspace({ agent, aiAvailable, resources }: {
  agent: Agent; aiAvailable: boolean; resources: ReturnType<typeof agentResourceCatalog>;
}) {
  const router = useRouter();
  const template = agentTemplate(agent.templateId);
  const skill = template && agentSkill(template.skillId);
  const sources = agent.sources as AgentSource[];
  const saved = agent.obligations as SavedObligation[];
  const pendingRuns = agent.runs.filter((run) => run.status === "proposed");
  const reviewedRuns = agent.runs.filter((run) => run.status === "returned" || run.status === "rejected");
  const returnedRuns = reviewedRuns.filter((run) => run.status === "returned" && run.isOwn && !run.addressedAt);
  const historyRuns = reviewedRuns.filter((run) => !returnedRuns.includes(run));
  const isDraft = agent.status === "draft";
  const [requestedView, setRequestedView] = useState<View | null>(null);
  const [initialView] = useState<View>(() => returnedRuns.length || (agent.canManage && pendingRuns.length) ? "review" : "run");
  const view = isDraft ? "settings" : requestedView ?? initialView;
  const evidenceInput = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const [name, setName] = useState(agent.name);
  const [instructions, setInstructions] = useState(agent.instructions);
  const [revision, setRevision] = useState(agent.revision);
  const [sourceId, setSourceId] = useState(sources[0]?.id ?? "");
  const [reviewId, setReviewId] = useState("");
  const [quote, setQuote] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ObligationInput>>({});
  const [manualOpen, setManualOpen] = useState(!aiAvailable);
  const [configError, setConfigError] = useState("");
  const [uploadError, setUploadError] = useState("");
  const [proposalError, setProposalError] = useState("");
  const [configMessage, setConfigMessage] = useState("");
  const [proposalNotice, setProposalNotice] = useState<{ message: string; submitted?: boolean } | null>(null);
  const [decisionMessage, setDecisionMessage] = useState("");
  const [configPending, startConfig] = useTransition();
  const [manualPending, startManual] = useTransition();
  const [uploadPending, setUploadPending] = useState(false);
  const [suggestPending, setSuggestPending] = useState(false);
  const busy = manualPending || uploadPending || suggestPending;
  const selectedSource = sources.find((source) => source.id === sourceId);
  const selectedRun = pendingRuns.find((run) => run.id === reviewId) ?? pendingRuns[0];
  const reviewSource = sources.find((source) => source.id === selectedRun?.source_id);
  const draft = drafts[sourceId] ?? emptyProposal;
  const sourceNames = new Map(sources.map((source) => [source.id, source.filename]));

  useEffect(() => {
    function readHash() { setRequestedView(viewFromHash(window.location.hash)); }
    readHash();
    window.addEventListener("hashchange", readHash);
    return () => window.removeEventListener("hashchange", readHash);
  }, []);

  function openView(next: View) {
    const anchor = views.find((item) => item.id === next)?.anchor;
    if (anchor && window.location.hash !== `#${anchor}`) window.history.pushState(null, "", `#${anchor}`);
    setRequestedView(next);
  }

  function chooseSource(nextId: string) {
    setSourceId(nextId);
    setProposalError("");
    setProposalNotice(null);
  }

  function updateDraft(change: Partial<ObligationInput>) {
    setDrafts((current) => ({ ...current, [sourceId]: { ...(current[sourceId] ?? emptyProposal), ...change } }));
  }

  function save(activate: boolean) {
    setConfigError(""); setConfigMessage("");
    startConfig(async () => {
      const result = await saveContractAgent(agent.id, { name, instructions, expectedRevision: revision, activate });
      if (!result.saved) { setConfigError(result.error); return; }
      setRevision(result.saved.revision);
      if (activate) openView("run");
      else setConfigMessage("Settings saved.");
      router.refresh();
    });
  }

  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file || busy) return;
    setUploadError("");
    if (file.size > 5 * 1024 * 1024) { setUploadError("Choose a file up to 5 MB."); return; }
    setUploadPending(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`/api/agents/${agent.id}/upload`, { method: "POST", body: form });
      const result = await response.json() as { id?: string; error?: string };
      if (!response.ok || !result.id) { setUploadError(result.error || "Upload failed."); return; }
      chooseSource(result.id);
      setFile(null);
      if (fileInput.current) fileInput.current.value = "";
      setProposalNotice({ message: "Source converted and saved. Inspect it before proposing obligations." });
      router.refresh();
    } catch { setUploadError("Upload failed. Your file selection is still here."); }
    finally { setUploadPending(false); }
  }

  async function suggest() {
    if (!selectedSource || !aiAvailable || busy) return;
    setProposalError(""); setProposalNotice(null); setSuggestPending(true);
    try {
      const response = await fetch(`/api/agents/${agent.id}/suggest`, { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ sourceId }) });
      const result = await response.json() as { runId?: string; question?: string; error?: string };
      if (!response.ok || result.error) { setProposalError(result.error || "Could not create a proposal."); return; }
      if (result.runId) {
        setQuote(""); setReviewId(result.runId); setDecisionMessage("");
        setProposalNotice({ submitted: true,
          message: result.question ? `Proposal submitted for review. Question from extraction: ${result.question}` : "Proposal submitted for review." });
        router.refresh();
      } else setProposalNotice({ message: result.question || "No explicit obligations found. Add one manually if needed." });
    } catch { setProposalError("Could not create a proposal. The source is still available."); }
    finally { setSuggestPending(false); }
  }

  function manual(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSource || busy) return;
    setProposalError(""); setProposalNotice(null);
    startManual(async () => {
      const result = await addManualObligation(agent.id, sourceId, draft);
      if (!result.proposed) { setProposalError(result.error); return; }
      setDrafts((current) => ({ ...current, [sourceId]: emptyProposal }));
      setQuote(""); setReviewId(result.proposed.id); setDecisionMessage("");
      setProposalNotice({ submitted: true, message: "Manual proposal submitted for review." });
      router.refresh();
    });
  }

  return <div className="agent-flow">
    {!isDraft && <nav className="library-nav agent-view-nav" aria-label="Agent workspace">
      {views.map((item) => <a key={item.id} href={`#${item.anchor}`} aria-current={view === item.id ? "page" : undefined}
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          openView(item.id);
        }}>{item.label}{item.id === "review" && pendingRuns.length > 0 && <span>{pendingRuns.length}</span>}</a>)}
    </nav>}

    {view === "settings" && <div id="agent-config" className="agent-settings-layout">
      <section className="panel content-panel agent-config"><h2>{isDraft ? "Set up this agent" : "Agent settings"}</h2>
        <p className="muted">{isDraft ? "Review the skill and conversion tools before activating this agent." :
          "Department guidance supplements the skill for future proposals."}</p>
        {agent.canManage ? <form className="agent-form" onSubmit={(event) => { event.preventDefault(); save(false); }}>
          <label>Agent name<input required value={name} minLength={2} maxLength={100} onChange={(event) => setName(event.target.value)} /></label>
          <label>Department guidance (optional)<textarea value={instructions} maxLength={2000}
            onChange={(event) => setInstructions(event.target.value)} /></label>
          <div className="button-group">
            {isDraft && <button type="button" className="button button-primary" disabled={configPending || name.trim().length < 2}
              onClick={() => save(true)}>Activate agent</button>}
            <button className={`button ${isDraft ? "button-secondary" : "button-primary"}`} type="submit"
              disabled={configPending || name === agent.name && instructions === agent.instructions}>
              {configPending ? "Saving…" : isDraft ? "Save draft" : "Save changes"}
            </button>
          </div>
        </form> : <>{agent.instructions && <p className="agent-instructions">{agent.instructions}</p>}
          {isDraft && <p className="field-hint">A department admin can activate this agent.</p>}</>}
        {configError && <p className="form-error" role="alert">{configError}</p>}
        {configMessage && <p className="notice" role="status">{configMessage}</p>}
      </section>
      <section className="panel content-panel agent-capabilities" aria-labelledby="agent-capabilities-heading">
        <h2 id="agent-capabilities-heading">Skill and tools</h2>
        {skill && <div className="agent-capability"><h3>{skill.name} <small>v{skill.version}</small></h3>
          <details><summary>Skill instructions</summary><ul>{skill.instructions.map((line) => <li key={line}>{line}</li>)}</ul></details>
        </div>}
        <div className="agent-capability"><h3>Conversion tools</h3>
          <p className="muted">Available file formats use the tools selected for this agent. Converted files are saved in {template?.inputObjectName ?? "Contracts"}.</p>
          <ul className="module-resource-list">{agent.sourceTools.map((kind) => <li key={kind}>
            <strong>{documentTools[kind].name}</strong><small>{documentTools[kind].formats}</small>
          </li>)}</ul>
        </div>
        <AgentResourceAttachments agentId={agent.id} canManage={agent.canManage} catalog={resources} />
      </section>
    </div>}

    {view === "run" && <div id="agent-upload" className="agent-workspace-grid">
      <section className="panel content-panel" aria-labelledby="agent-run-heading">
        <h2 id="agent-run-heading">Run on a contract</h2>
        <p className="muted">Choose a contract and submit proposed obligations for department review.</p>
        {returnedRuns.some((run) => run.source_id === sourceId) && <div className="notice">
          <strong>Feedback on this source</strong>
          {returnedRuns.filter((run) => run.source_id === sourceId).map((run) => <p key={run.id}>{run.reviewReason}</p>)}
        </div>}
        {sources.length > 0 && <label className="agent-source-select">Source contract
          <select value={sourceId} disabled={busy} onChange={(event) => chooseSource(event.target.value)}>
            {!selectedSource && <option value={sourceId}>Loading source…</option>}
            {sources.map((source) => <option key={source.id} value={source.id}>{source.filename} · {formatTimestamp(source.uploadedAt)}</option>)}
          </select></label>}
        <details key={sources.length > 0 ? "has-sources" : "empty"} className="agent-run-disclosure" open={!sources.length || Boolean(file) ? true : undefined}>
          <summary>Upload a contract</summary>
          <form className="agent-form" onSubmit={upload} aria-busy={uploadPending}>
            <p className="muted">Department members can read uploaded files. PDF, Word, Excel, CSV, and text files up to 5 MB.</p>
            <label>Choose a file<input ref={fileInput} type="file"
              accept={[agent.sourceTools.includes("document") && ".pdf,.docx,.txt",
                agent.sourceTools.includes("spreadsheet") && ".xlsx,.csv"].filter(Boolean).join(",")}
              disabled={busy} onChange={(event) => { setFile(event.target.files?.[0] || null); setUploadError(""); }} /></label>
            {file && <p className="field-hint">{file.name}</p>}
            <button className="button button-secondary" disabled={!file || busy} type="submit">{uploadPending ? "Uploading…" : "Upload contract"}</button>
            {uploadError && <p className="form-error" role="alert">{uploadError}</p>}
          </form>
        </details>
        {selectedSource && <div id="agent-propose" className="agent-run-proposal">
          {aiAvailable ? <div className="agent-ai-option">
            <p>The {skill?.name ?? "extraction"} skill uses the converted source and department guidance to draft a proposal for review.</p>
            <button className="button button-primary" type="button" disabled={busy} onClick={suggest}>
              {suggestPending ? "Extracting obligations…" : "Run obligation skill with AI"}</button>
          </div> : <p className="field-hint">AI extraction is unavailable. You can add an obligation manually.</p>}
          <details className="agent-run-disclosure" open={manualOpen} onToggle={(event) => setManualOpen(event.currentTarget.open)}>
            <summary>Add an obligation manually</summary>
            <form className="agent-form" onSubmit={manual}>
              <label>Title<input required minLength={2} maxLength={180} value={draft.title}
                onChange={(event) => updateDraft({ title: event.target.value })} /></label>
              <label>Details<textarea required minLength={2} maxLength={2000} value={draft.details}
                onChange={(event) => updateDraft({ details: event.target.value })} /></label>
              <div className="agent-fields"><label>Due date stated in source<input type="date" value={draft.dueDate ?? ""}
                onChange={(event) => updateDraft({ dueDate: event.target.value || null })} /></label>
                <label>Owner stated in source<input maxLength={160} value={draft.owner ?? ""}
                  onChange={(event) => updateDraft({ owner: event.target.value || null })} /></label></div>
              <label>Exact source quote<textarea ref={evidenceInput} required minLength={2} maxLength={700} value={draft.evidence}
                onChange={(event) => updateDraft({ evidence: event.target.value })} /></label>
              <button className={`button ${aiAvailable ? "button-secondary" : "button-primary"}`} disabled={busy}>
                {manualPending ? "Submitting…" : "Submit for review"}</button>
            </form>
          </details>
        </div>}
        {proposalError && <p className="form-error" role="alert">{proposalError}</p>}
        {proposalNotice && <p className="notice" role="status">{proposalNotice.message}</p>}
        {proposalNotice?.submitted && <button type="button" className="button button-secondary"
          onClick={() => openView("review")}>View review queue</button>}
      </section>
      {selectedSource && <AgentSourcePreview key={selectedSource.id} agentId={agent.id} source={selectedSource}
        onQuote={(evidence) => { setManualOpen(true); updateDraft({ evidence }); requestAnimationFrame(() => evidenceInput.current?.focus()); }} />}
    </div>}

    {view === "review" && <div id="agent-review" className="agent-workspace-grid">
      <section className="panel content-panel" aria-labelledby="agent-review-heading">
        <h2 id="agent-review-heading">{agent.canManage ? "Review queue" : "Proposals and feedback"}</h2>
        {decisionMessage && <div className="notice"><p role="status">{decisionMessage}</p>
          {saved.length > 0 && <button type="button" className="text-link agent-inline-action" onClick={() => openView("records")}>View records</button>}</div>}
        {returnedRuns.length > 0 && <div className="agent-feedback">
          <h3>Returned to you</h3>
          {returnedRuns.map((run) => <div key={run.id}>
            <strong>{sourceNames.get(run.source_id)}</strong><p>{run.reviewReason}</p>
            <button className="button button-secondary" type="button" onClick={() => {
              chooseSource(run.source_id); openView("run");
            }}>Revise proposal</button>
          </div>)}
        </div>}
        {selectedRun ? <>
          <label className="agent-source-select">Proposal awaiting review
            <select value={selectedRun.id} onChange={(event) => { setQuote(""); setReviewId(event.target.value); setDecisionMessage(""); }}>
              {pendingRuns.map((run) => <option key={run.id} value={run.id}>
                {sourceNames.get(run.source_id) ?? "Source file"} · {run.origin === "ai" ? "AI" : "Manual"} · {formatTimestamp(run.created_at)}
              </option>)}
            </select>
          </label>
          <ReviewRun key={selectedRun.id} agentId={agent.id} run={selectedRun}
            sourceName={reviewSource?.filename || "source file"} canManage={agent.canManage} onDecision={(message) => { setQuote(""); setDecisionMessage(message); }}
            onFindQuote={(next) => { setQuote(next); document.getElementById("agent-source")?.focus({ preventScroll: true }); }} />
        </> : <p className="muted">No proposals are awaiting review.</p>}
        {historyRuns.length > 0 && <details className="agent-reviewed-history"><summary>Returned and rejected proposals ({historyRuns.length})</summary>
          <ul className="module-resource-list">{historyRuns.map((run) => <li key={run.id}>
            <strong>{run.status === "returned" ? "Returned for changes" : "Rejected"}</strong>
            <small>{sourceNames.get(run.source_id) ?? "Source file"} · {run.reviewedBy || "Department admin"}{run.reviewedAt && ` · ${formatTimestamp(run.reviewedAt)}`}</small>
            <p>{run.reviewReason}</p>
          </li>)}</ul></details>}
      </section>
      {selectedRun && reviewSource && <AgentSourcePreview key={selectedRun.id} agentId={agent.id} source={reviewSource} quote={quote} />}
    </div>}

    {view === "records" && <section id="agent-output" className="panel content-panel agent-output">
      <h2>Saved obligations <span>{saved.length}</span></h2>
      {saved.length ? <ul className="module-resource-list">{saved.map((item) => <li key={item.id}>
        <strong>{item.title}</strong><p>{item.details}</p>
        <small>{item.dueDate || "No stated due date"} · {item.owner || "No stated owner"}</small>
        <blockquote>{item.evidence}</blockquote>
        <small><a className="text-link" href={`/api/agents/${agent.id}/sources/${item.sourceId}`}>{sourceNames.get(item.sourceId) ?? "Source file"}</a> · Approved by {item.approvedBy} on {formatTimestamp(item.approvedAt)}</small>
      </li>)}</ul> : <p className="muted">Records appear here after a department admin approves a proposal.</p>}
    </section>}
  </div>;
}
