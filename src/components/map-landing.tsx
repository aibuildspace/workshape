"use client";

import Link from "next/link";
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { ArrowUp, ChevronDown, ChevronRight, FileDown, FileText, ListOrdered, LoaderCircle, MapPlus, Plus, Sparkles, Upload, Workflow, X } from "lucide-react";
import { chatFileError, chatFileExtensions } from "@/lib/chat-file-limits";
import { importMapMarkdown } from "@/lib/map-markdown";
import type { DepartmentMap } from "@/lib/department-map-schema";
import { Greeting } from "./greeting";
import { takeMapBrief } from "./map-draft-link";
import { MapScope } from "./map-scope";
import { MapAttachments, requestMapSuggestion } from "./map-attachments";
import type { MapDirectory, MapEditorStart } from "./map-workspace";

type Answer = { answer: string; sources: { id: string; name: string; domainId: string; version: number }[] };
type Start = { kind: "blank" } | { kind: "outline"; map: DepartmentMap } | { kind: "suggest"; description: string; files: File[] };

export function MapLanding({ compose, firstName, actorId, model, departments, scope, setScope, open, newButton, pending, setPending }: {
  compose: string | null; firstName: string; actorId: string; model: string | null; departments: MapDirectory["departments"]; scope: string;
  setScope: (value: string) => void; open: (start: MapEditorStart) => void; newButton: RefObject<HTMLButtonElement | null>;
  pending: boolean; setPending: (value: boolean) => void;
}) {
  const [mode, setMode] = useState<"auto" | "suggest" | "ask" | "outline">(model ? "auto" : "outline");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  const [response, setAnswer] = useState<{ scope: string; data: Answer }>();
  const answer = response?.scope === scope ? response.data : undefined;
  const [files, setFiles] = useState<File[]>([]);
  const [requested, setRequested] = useState<Start>();
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLDialogElement>(null);
  const upload = useRef<HTMLInputElement>(null);
  const importInput = useRef<HTMLInputElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const available = departments.length > 0;
  const asking = mode === "ask" || (mode === "auto" && !files.length && /\?\s*$/.test(description));
  const disabled = pending || !available;
  const actionLabel = asking ? "Ask maps" : mode === "outline" ? "Open outline" : "Draft process";
  const hasContent = files.length > 0 || !!description.trim();

  async function start(action: Start, id = scope || (departments.length === 1 ? departments[0].id : "")) {
    setError("");
    if (!id) { setRequested(action); picker.current?.showModal(); return; }
    const { signal } = request.current = new AbortController();
    setPending(true);
    try {
      const response = await fetch(`/api/department-map/${id}`, { method: "POST", signal, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "start" }) });
      const initial = await response.json();
      if (!response.ok) { setError(initial.error); return; }
      const editor: MapEditorStart = { domainId: id, initial, backHref: `/modules/${id}?view=processes`, backLabel: initial.department.name };
      if (action.kind === "blank") editor.blank = true;
      if (action.kind === "outline") editor.imported = action.map;
      if (action.kind === "suggest") {
        const { description, files } = action;
        const brief = description.trim() || "Document the current process from the attached files.";
        const suggestion = await requestMapSuggestion(actorId, id, { description: brief, mapId: null, revision: 0 }, files, signal);
        const result = await suggestion.json();
        if (!suggestion.ok) { setError(result.error); return; }
        editor.suggestion = { description: brief, map: result.map, reply: result.reply, filenames: files.map((file) => file.name) };
      }
      if (!signal.aborted) open(editor);
    } catch { setError("Could not open the draft. Your input is still here. Try again."); }
    finally { setPending(false); }
  }

  const receiveBrief = useEffectEvent((id: string) => {
    const brief = takeMapBrief(id, actorId);
    if (!brief) return;
    const department = departments.find(({ id }) => id === brief.domainId);
    setScope(department?.id ?? "");
    setDescription(brief.description);
    if (brief.domainId && !department) {
      setError("That department is no longer available. Choose another department.");
      return;
    }
    if (!model) {
      setError("AI drafting is unavailable. Paste a list of steps or start a blank map.");
      return;
    }
    const files = [...brief.files];
    setFiles(files);
    setMode("suggest");
    // The Home shortcut only copies input. Only the explicit Draft process
    // action from a resolved chat request has a department and starts generation.
    if (department) void start({ kind: "suggest", description: brief.description, files }, department.id);
  });
  useEffect(() => {
    if (!compose) return;
    // Consume once after the navigation commits, even with Strict Mode effect replay.
    const frame = requestAnimationFrame(() => receiveBrief(compose));
    return () => cancelAnimationFrame(frame);
  }, [compose]);

  async function ask() {
    const { signal } = request.current = new AbortController();
    setPending(true); setError(""); setAnswer(undefined);
    try {
      const response = await fetch("/api/department-map/ask", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: description, domainId: scope || null }), signal });
      const result = await response.json();
      if (!response.ok) setError(result.error);
      else setAnswer({ scope, data: result });
    } catch { setError("Could not answer. Your question is still here. Try again."); }
    finally { setPending(false); }
  }

  async function importFile(file: File) {
    if (!/\.md$/i.test(file.name) || file.size > 1024 * 1024) {
      setError("Choose a Markdown (.md) file up to 1 MB."); return;
    }
    try { await start({ kind: "outline", map: importMapMarkdown(await file.text(), file.name) }); }
    catch (error) { setError(error instanceof Error ? error.message : "Choose a valid Markdown file."); }
  }
  function attach(incoming: FileList) {
    if (disabled || !incoming.length) return;
    if (incoming.length === 1 && /\.md$/i.test(incoming[0].name)) { void importFile(incoming[0]); return; }
    if (!model) { setError("Import a Markdown file or paste a list of steps instead."); return; }
    const next = [...files, ...Array.from(incoming)];
    const problem = chatFileError(next);
    setError(problem ?? "");
    if (!problem) { setFiles(next); setMode("suggest"); setAnswer(undefined); composer.current?.focus(); }
  }
  function submit() {
    if (disabled) return;
    if (asking) return void ask();
    if (mode !== "outline") return void start({ kind: "suggest", description, files });
    try { void start({ kind: "outline", map: importMapMarkdown(description, "New process.md") }); }
    catch (error) { setError(error instanceof Error ? error.message : "Review the outline."); }
  }
  const canUpload = model && !asking && mode !== "outline";
  return <section className="map-landing" data-dragging={dragging}
    onDragOver={(event) => { if (event.dataTransfer.types.includes("Files")) { event.preventDefault(); setDragging(true); } }}
    onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
    onDrop={(event) => { event.preventDefault(); setDragging(false); attach(event.dataTransfer.files); }}>
    <input hidden type="file" ref={upload} aria-label="Upload process files" multiple accept={chatFileExtensions.join(",")}
      onChange={(event) => { if (event.target.files) attach(event.target.files); event.target.value = ""; }} />
    <input hidden type="file" ref={importInput} aria-label="Import Markdown file" accept=".md"
      onChange={(event) => { const file = event.target.files?.[0]; if (file) void importFile(file); event.target.value = ""; }} />
    <div className="map-hero">
      <Greeting name={firstName} />
      <h1><b>Describe a <span>process</span>.</b> We <span>map</span> it.</h1>
      {available ? <>
        <div className="map-subtitle">{asking ? "Ask a question about approved processes in" :
          mode === "outline" ? "What would you like to map in" : "What would you like to map or ask across"}
          <MapScope compact departments={departments} value={scope} onChange={(value) => { setScope(value); setAnswer(undefined); setError(""); }} disabled={pending} />?</div>
        <form className="map-composer" onSubmit={(event) => { event.preventDefault(); submit(); }}>
          <textarea ref={composer} autoFocus rows={2} disabled={pending} required={!files.length} aria-label={mode === "ask" ? "Ask about approved maps" : "Describe a process"}
            maxLength={asking ? 1000 : 6000} minLength={asking || mode === "outline" ? 2 : 12} value={description}
            placeholder={asking ? "Which teams handle exceptions?" : mode === "outline" ? "# Process name, then one bullet for each step…" : "Describe a process, ask about your maps, or add files…"}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing && mode !== "outline") {
                event.preventDefault(); event.currentTarget.form?.requestSubmit();
              }
            }} onChange={(event) => { setDescription(event.target.value); setError(""); setAnswer(undefined); }} />
          <MapAttachments files={files} pending={pending} onChange={setFiles} />
          <div className="map-composer-bar">
            {!asking && <button type="button" className="map-round" disabled={pending} title={canUpload ? "Attach files" : "Import Markdown"}
              aria-label={canUpload ? "Attach files" : "Import Markdown"} onClick={() => (canUpload ? upload : importInput).current?.click()}><Plus /></button>}
            {model && <label className="map-mode"><Sparkles />
              <select aria-label="Process action" value={mode} disabled={pending || !!files.length}
                onChange={(event) => { setMode(event.target.value as typeof mode); setAnswer(undefined); setError(""); composer.current?.focus(); }}>
                <option value="auto">Auto</option><option value="suggest">Map process</option><option value="ask">Ask maps</option><option value="outline">Use outline</option>
              </select><ChevronDown /></label>}
            <span className="map-model">{mode === "outline" ? "Manual outline" : model}</span>
            <button className="map-round map-send" type="submit" aria-label={actionLabel}
              title={actionLabel} disabled={pending || !hasContent}>
              {hasContent && <span>{actionLabel}</span>}
              {pending ? <LoaderCircle className="map-spinner" /> : <ArrowUp />}</button>
          </div>
        </form>
        {pending && <p role="status" className="map-hint">{asking ? "Checking approved maps…" : "Preparing your draft…"}</p>}
        {!!files.length && <p className="map-hint">File text goes to the AI provider when you send. Only the draft you save is shared.</p>}
        {mode === "outline" && <p className="map-hint">Use a heading and up to 30 list items. The first and last items become Start and End. Your text stays in notes.md.</p>}
        {error && <p className="map-error" role="alert">{error}</p>}
        {answer && <article className="map-answer" aria-live="polite">
          <button className="map-icon" aria-label="Close answer" onClick={() => setAnswer(undefined)}><X /></button>
          <p>{answer.answer}</p>
          {answer.sources.map((source) => <Link key={source.id} href={`/modules/${source.domainId}/maps/${source.id}`}>
            <Workflow /> {source.name} · v{source.version}</Link>)}
        </article>}
        <div className="map-quick">
          <button type="button" disabled={pending} onClick={() => {
            setAnswer(undefined); setError("");
            if (model) setMode("suggest");
            setDescription((text) => {
              const prefix = model ? "Document the current process as it works today. " : "# Current process\n- ";
              if ((!model && text) || text.startsWith(prefix) || text.length + prefix.length > 6000) return text;
              return prefix + text;
            });
            composer.current?.focus();
          }}><FileText /> Document as-is</button>
          {model && <button type="button" disabled={pending || !!files.length} aria-pressed={mode === "outline"} onClick={() => {
            setAnswer(undefined); setError(""); setMode(mode === "outline" ? "auto" : "outline");
            composer.current?.focus();
          }}><ListOrdered /> Use outline</button>}
          <button type="button" ref={newButton} disabled={pending} onClick={() => void start({ kind: "blank" })}><MapPlus /> Blank map</button>
        </div>
      </> : <p className="map-no-access">You need department membership to create or open a map. <Link href="/modules">View departments</Link></p>}
    </div>
    {available && <div className="map-imports">
      {model && <button type="button" disabled={pending} onClick={() => upload.current?.click()}>
        <Upload /><strong>Upload your files <ChevronRight /></strong><small>SOPs, transcripts, or process documents</small></button>}
      <button type="button" disabled={pending} onClick={() => importInput.current?.click()}>
        <FileDown /><strong>Import a map <ChevronRight /></strong><small>Workshape diagram.md or a Markdown outline</small></button>
    </div>}
    <dialog ref={picker} className="workspace-dialog map-department-picker" aria-labelledby="choose-department">
      <div className="workspace-dialog-header"><div><h2 id="choose-department">Choose a department</h2>
        <p>Members can see the map once you save the draft.</p></div>
        <button type="button" className="map-icon" aria-label="Close" onClick={() => picker.current?.close()}><X /></button></div>
      <div className="workspace-dialog-body">{departments.map((dept) => <button type="button" key={dept.id}
        onClick={() => { picker.current?.close(); setScope(dept.id); if (requested) void start(requested, dept.id); }}>
        {dept.name}<ChevronRight /></button>)}</div>
    </dialog>
  </section>;
}
