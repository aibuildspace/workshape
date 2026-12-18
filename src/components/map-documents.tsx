import { useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import { Download, Eye, Pencil, Plus, X } from "lucide-react";
import { mapNotesLimit, type DepartmentMap } from "@/lib/department-map-schema";
import { mapFileNames, mapMarkdown, mapOrder, mapTopics, type MapFile } from "@/lib/map-markdown";

type OutlineProps = {
  map: DepartmentMap; activeId?: string; onFocusStep: (id: string) => void; onEditStep: (id: string) => void;
};

function MapOutline({ map, activeId, onFocusStep, onEditStep }: OutlineProps) {
  const { boxes, outgoing, visited } = mapOrder(map);
  const active = useRef<HTMLLIElement>(null);
  useEffect(() => {
    active.current?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  if (!map.steps.length) return <p className="muted">Add a start box to see the steps here.</p>;
  return <section className="map-outline" aria-label="Process outline">
    <h2>Process steps <span>{map.steps.length}</span></h2>
    <ol>{[...visited].map((id, index) => {
      const step = boxes.get(id)!;
      const targets = outgoing.get(id)!;
      const name = step.label || "Untitled box";
      const selected = activeId === id;
      return <li key={id} ref={selected ? active : null} data-selected={selected}>
        <button type="button" className="map-outline-step" aria-current={selected ? "step" : undefined}
          aria-label={`Focus step ${index + 1} · ${name}`} title="Focus on canvas" onClick={() => onFocusStep(id)}>
          <span data-kind={step.kind}>{index + 1}</span>
          <span><strong>{name}</strong>
            <small>{step.kind}{step.owner && ` · ${step.owner}`}{targets.length > 1 && ` · ${targets.length} paths`}</small>
          </span>
        </button>
        <button className="map-icon" type="button" aria-label={`Edit step ${index + 1} · ${name}`}
          title="Edit step" onClick={() => onEditStep(id)}><Pencil /></button>
        {selected && (step.detail || targets.length > 1) && <div className="map-outline-detail">
          {step.detail && <p>{step.detail}</p>}
          {targets.length > 1 && targets.map((i) => {
            const { to, label } = map.connections[i];
            return <button key={i} type="button" onClick={() => onFocusStep(to)}>
              {label} → {boxes.get(to)?.label || "Untitled box"}</button>;
          })}
        </div>}
      </li>;
    })}</ol>
  </section>;
}

export function MapDocuments({ map, domainId, mapId, revision, dirty, sources, onEdit, onBlur, onClose, ...outline }: OutlineProps & {
  domainId: string; mapId: string | null; revision: number; dirty: boolean;
  sources: { id: string; name: string }[]; onEdit: (value: string) => void; onBlur: () => void; onClose: () => void;
}) {
  const [file, setFile] = useState<MapFile>("overview.md");
  const [mode, setMode] = useState<"Steps" | "Preview" | "Source">("Steps");
  const source = mode === "Source";
  const [error, setError] = useState("");
  const notes = useRef<HTMLTextAreaElement>(null);
  const files = useMemo(() => mapMarkdown(map, sources), [map, sources]);
  const editing = file === "notes.md" && source;
  const editable = file === "notes.md";
  const content = files[file];
  const headings = new Set(files["notes.md"].split("\n").filter((line) => /^#+\s/.test(line))
    .map((line) => line.replace(/^#+\s+/, "").trim().toLowerCase()));
  const missing = mapTopics.filter((topic) => !headings.has(topic.toLowerCase()));
  const canDownload = mapId && !dirty;
  function select(next: MapFile) {
    if (file === next) return;
    setFile(next);
    setMode(next === "overview.md" ? "Steps" : next === "notes.md" && files[next] ? "Preview" : "Source");
    setError("");
  }
  function addTopic(topic: string) {
    const next = (files["notes.md"] ? files["notes.md"].trimEnd() + "\n\n" : "") + `## ${topic}\n\n`;
    if (next.length > mapNotesLimit) { setError("There isn’t enough space in notes.md for another heading."); return; }
    select("notes.md"); setMode("Source"); onEdit(next); onBlur();
    requestAnimationFrame(() => { notes.current?.focus(); notes.current?.setSelectionRange(next.length, next.length); });
  }
  async function download() {
    setError("");
    try {
      const response = await fetch(`/api/department-map/${domainId}/files/${file}?mapId=${mapId}&revision=${revision}`);
      if (!response.ok) { setError(await response.text()); return; }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(await response.blob());
      link.download = file;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch { setError("Unable to download the file. Try again."); }
  }
  return <section className="map-documents" aria-label="Process files">
    <div className="map-file-tabs" role="group" aria-label="Markdown files">
      {mapFileNames.map((name) => <button type="button" key={name} aria-pressed={name === file}
        onClick={() => select(name)}>{name}</button>)}
      <button className="map-icon" type="button" aria-label="Close process files" title="Close process files" onClick={onClose}><X /></button>
    </div>
    <div className="map-doc-tools">
      {file === "overview.md" ? <div className="map-document-modes" role="group" aria-label="Overview display">
        {(["Steps", "Preview", "Source"] as const).map((option) => <button key={option} type="button"
          aria-pressed={mode === option} onClick={() => setMode(option)}>{option}</button>)}
      </div> : <>
        <small>{dirty || !mapId ? "Save to download" : `Draft · r${revision}`}</small>
        {editable && <button type="button" onClick={() => setMode(source ? "Preview" : "Source")}>
          {source ? <><Eye /> Preview</> : <><Pencil /> Edit</>}</button>}
      </>}
      <button type="button" disabled={!canDownload} aria-label={`Download ${file}`} title={canDownload ? `Download ${file}` : "Save to download"}
        onClick={download}><Download /> <span>Download</span></button>
    </div>
    {error && <p className="map-error" role="alert">{error}</p>}
    {editing ? <textarea ref={notes} autoFocus className="map-notes-editor" aria-label="Markdown notes" maxLength={mapNotesLimit}
      placeholder="Write Markdown notes for your department…" value={content} onChange={(event) => onEdit(event.target.value)} onBlur={onBlur} /> :
      <div key={file + mode} className="map-doc-body" tabIndex={0}>
        {mode === "Steps" ? <MapOutline map={map} {...outline} /> : source ? <pre>{content}</pre> : <article>
          <Markdown skipHtml disallowedElements={["img", "a"]} unwrapDisallowed>{content || "No notes yet. Select Edit to start."}</Markdown>
        </article>}
        {(mode === "Steps" || editable && !source) && missing.length > 0 && <section className="map-topics">
          <h3>Still to document <small>{missing.length}</small></h3>
          <p>Add a section to notes.md</p>
          {missing.map((topic) => <button type="button" key={topic} onClick={() => addTopic(topic)}><Plus />{topic}</button>)}
        </section>}
      </div>}
    {editing && <small className="map-notes-count">{content.length.toLocaleString("en")} / 16,000 · Shared with members when saved</small>}
  </section>;
}
