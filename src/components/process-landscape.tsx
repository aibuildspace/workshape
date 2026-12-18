"use client";

import Link from "next/link";
import { ArrowLeft, List, Network, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { processLandscape } from "@/lib/process-landscape";

type Landscape = ReturnType<typeof processLandscape>;
type MapItem = Landscape["maps"][number];
type LinkItem = Landscape["links"][number];
type Path = { id: string; d: string };

export function ProcessLandscape({ initial, aiAvailable }: { initial: Landscape; aiAvailable: boolean }) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [view, setView] = useState<"map" | "list" | "auto">("auto");
  const [selectedId, setSelectedId] = useState(initial.links[0]?.sourceMapId ?? initial.maps[0]?.id ?? "");
  const [editing, setEditing] = useState<LinkItem | "new" | null>(null);
  const [targetId, setTargetId] = useState("");
  const [label, setLabel] = useState("");
  const [aiDescription, setAiDescription] = useState("");
  const [aiSuggestion, setAiSuggestion] = useState<{ reason: string; question: string | null } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [paths, setPaths] = useState<Path[]>([]);
  const boardRef = useRef<HTMLDivElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    setView(window.matchMedia("(max-width: 640px)").matches ? "list" : "map");
  }, []);
  const firstSourceDomain = initial.maps.find((map) => map.id === initial.links[0]?.sourceMapId)?.domainId;
  const departments = initial.departments.map((item) => [item.id, item.name] as const)
    .sort((a, b) => Number(b[0] === firstSourceDomain) - Number(a[0] === firstSourceDomain));
  const matches = initial.maps.filter((map) => (!department || map.domainId === department) &&
    (!query || `${map.name} ${map.purpose} ${map.domainName}`.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  const matchIds = new Set(matches.map((map) => map.id));
  const contextIds = new Set(initial.links.flatMap((link) => matchIds.has(link.sourceMapId) || matchIds.has(link.targetMapId)
    ? [link.sourceMapId, link.targetMapId] : []));
  const visible = initial.maps.filter((map) => matchIds.has(map.id) || contextIds.has(map.id));
  const visibleIds = new Set(visible.map((map) => map.id));
  const selected = visible.find((map) => map.id === selectedId) ?? matches[0];
  const related = selected ? initial.links.filter((link) =>
    (link.sourceMapId === selected.id || link.targetMapId === selected.id) &&
    visibleIds.has(link.sourceMapId) && visibleIds.has(link.targetMapId)) : [];
  const relatedIds = new Set(related.map((link) => link.sourceMapId === selected?.id ? link.targetMapId : link.sourceMapId));
  const visibleKey = visible.map((map) => map.id).join(",");
  const targetOptions = initial.maps.filter((map) => selected && map.domainId !== selected.domainId);
  const newTargets = targetOptions.filter((map) => !initial.links.some((link) =>
    link.sourceMapId === selected?.id && link.targetMapId === map.id));
  const dialogTargets = editing === "new" ? newTargets : targetOptions;
  const selectedSource = selected?.canLink ? selected : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (editing && !dialog.open) dialog.showModal();
    if (!editing && dialog.open) dialog.close();
  }, [editing]);

  useLayoutEffect(() => {
    const board = boardRef.current;
    if (!board || view !== "map" || !selected) { setPaths([]); return; }
    function measure() {
      if (!board) return;
      const base = board.getBoundingClientRect();
      setPaths(related.flatMap((link) => {
        const source = board.querySelector<HTMLElement>(`[data-map-id="${link.sourceMapId}"]`);
        const target = board.querySelector<HTMLElement>(`[data-map-id="${link.targetMapId}"]`);
        if (!source || !target) return [];
        const a = source.getBoundingClientRect();
        const b = target.getBoundingClientRect();
        const forward = a.left <= b.left;
        const x1 = (forward ? a.right : a.left) - base.left;
        const x2 = (forward ? b.left : b.right) - base.left;
        const y1 = a.top + a.height / 2 - base.top;
        const y2 = b.top + b.height / 2 - base.top;
        const bend = x1 + (x2 - x1) / 2;
        return [{ id: link.id, d: `M ${x1} ${y1} H ${bend} V ${y2} H ${x2}` }];
      }));
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [initial.links, selected?.id, view, visibleKey]);

  function openNew() {
    setTargetId(newTargets[0]?.id ?? ""); setLabel(""); setError(""); setAiSuggestion(null); setEditing("new");
  }
  function openExisting(link: LinkItem) {
    setTargetId(link.targetMapId); setLabel(link.label); setError(""); setAiSuggestion(null); setEditing(link);
  }
  async function suggestHandoff() {
    if (!selectedSource) return;
    setBusy(true); setError(""); setAiSuggestion(null);
    try {
      const response = await fetch("/api/process-landscape/suggest", { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceMapId: selectedSource.id, description: aiDescription }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "Could not suggest a handoff."); return; }
      if (result.targetMapId && newTargets.some((map) => map.id === result.targetMapId)) {
        setTargetId(result.targetMapId); setLabel(result.label ?? "");
      }
      setAiSuggestion({ reason: result.reason, question: result.question });
    } catch { setError("Could not suggest a handoff. You can enter it manually."); }
    finally { setBusy(false); }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedSource || !targetId) return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/process-landscape", { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", sourceMapId: selectedSource.id, targetMapId: targetId, label }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "Could not save the handoff."); return; }
      setEditing(null); router.refresh();
    } catch { setError("Could not save the handoff. Try again."); }
    finally { setBusy(false); }
  }
  async function remove() {
    if (!editing || editing === "new") return;
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/process-landscape", { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "remove", id: editing.id }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "Could not remove the handoff."); return; }
      setEditing(null); router.refresh();
    } catch { setError("Could not remove the handoff. Try again."); }
    finally { setBusy(false); }
  }

  return <div className="landscape-page" data-view={view}>
    <header className="landscape-heading"><div><Link className="department-breadcrumb" href="/maps"><ArrowLeft size={14} /> Processes</Link>
      <h1>Process landscape</h1><p>See how work moves between departments.</p></div></header>
    <div className="landscape-controls"><label className="landscape-search"><Search size={16} /><span className="sr-only">Search processes or departments</span>
      <input type="search" placeholder="Search processes or departments" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <label className="landscape-filter"><span className="sr-only">Department</span><select value={department}
        onChange={(event) => setDepartment(event.target.value)}><option value="">All departments</option>
        {departments.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
      <div className="landscape-view" role="group" aria-label="Landscape view">
        <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}><Network size={15} /> Map</button>
        <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}><List size={15} /> List</button>
      </div></div>
    {!visible.length ? <div className="landscape-empty">{initial.maps.length ? <>
      <strong>No processes match these filters</strong>
      <button className="button button-secondary" type="button"
        onClick={() => { setQuery(""); setDepartment(""); }}>Clear filters</button></> : initial.departments.length ? <>
        <strong>No process maps yet</strong><p>Create a process in a department to start mapping handoffs.</p>
        <ul>{initial.departments.map((item) => <li key={item.id}><Link href={`/modules/${item.id}?view=processes`}>{item.name} processes</Link></li>)}</ul>
      </> : "No departments are available to you yet."}</div> : <>
      {view !== "list" && <>
        <p className="landscape-scroll-hint muted">Scroll sideways to see the full map.</p>
        <div className="landscape-board-scroll" role="region" aria-label="Process map by department" tabIndex={0}>
        <div className="landscape-board" ref={boardRef} aria-describedby="landscape-explanation">
        <svg className="landscape-lines" aria-hidden="true"><defs><marker id="landscape-arrow" markerWidth="7" markerHeight="7"
          refX="6" refY="3.5" orient="auto"><path d="M 0 0 L 7 3.5 L 0 7" fill="none" stroke="currentColor" strokeWidth="1.4" /></marker></defs>
          {paths.map((path) => <path key={path.id} d={path.d} markerEnd="url(#landscape-arrow)" />)}</svg>
        {departments.filter(([id]) => visible.some((map) => map.domainId === id)).map(([id, name]) => {
          const maps = visible.filter((map) => map.domainId === id);
          const primary = maps.filter((map) => !relatedIds.has(map.id));
          const targets = maps.filter((map) => relatedIds.has(map.id));
          return <section className="landscape-lane" key={id} aria-label={`${name} processes`}>
            <h2>{name}</h2><div className="landscape-lane-primary">{primary.map((map) =>
              <button key={map.id} type="button" data-map-id={map.id} className="landscape-tile"
                data-selected={selected?.id === map.id} aria-pressed={selected?.id === map.id}
                onClick={() => setSelectedId(map.id)}>{map.name}</button>)}</div>
            <div className="landscape-lane-related">{targets.map((map) => {
              const link = related.find((item) => item.sourceMapId === map.id || item.targetMapId === map.id);
              return <div key={map.id} className="landscape-related-item"><span className="landscape-handoff-label">{link?.label}</span>
                <button type="button" data-map-id={map.id} className="landscape-tile is-related" aria-pressed={false}
                  onClick={() => setSelectedId(map.id)}>{map.name}</button></div>;
            })}</div>
          </section>;
        })}</div></div></>}
      {view !== "map" && <div className="landscape-list" role="region" aria-label="Processes by department">
        {departments.filter(([id]) => visible.some((map) => map.domainId === id)).map(([id, name]) =>
          <section key={id}><h2>{name}</h2><ul>{visible.filter((map) => map.domainId === id).map((map) =>
            <li key={map.id}><div><button type="button" aria-pressed={selected?.id === map.id}
              onClick={() => setSelectedId(map.id)}>{map.name}</button>
              {initial.links.filter((link) => link.sourceMapId === map.id && visibleIds.has(link.targetMapId)).map((link) => {
                const target = initial.maps.find((item) => item.id === link.targetMapId);
                return <small key={link.id}>→ {target?.domainName}: {target?.name} · {link.label}</small>;
              })}</div><span>{map.approvedVersion ? `Approved v${map.approvedVersion}` : "Draft"}</span></li>)}</ul></section>)}</div>}
      {selected && <section className="landscape-selection" aria-label="Selected process">
        <div><span className="landscape-selection-label">Selected process</span>
          <h2>{selected.name}</h2><p>{selected.domainName}{selected.approvedVersion ? ` · Approved v${selected.approvedVersion}` : " · Draft"}</p>
          {selected.purpose && <p>{selected.purpose}</p>}</div>
        <div className="landscape-selection-actions"><Link className="button button-secondary" href={`/modules/${selected.domainId}/maps/${selected.id}`}>Open process</Link>
          {selected.canLink && (newTargets.length ? <button type="button" className="button button-primary"
            onClick={openNew}>Link a process</button> : <small className="muted">{targetOptions.length
              ? "All available processes in other departments are linked." : "Add a process in another department to create a handoff."}</small>)}</div>
        {related.length > 0 && <ul className="landscape-link-list">{related.map((link) => {
          const other = initial.maps.find((map) => map.id === (link.sourceMapId === selected.id ? link.targetMapId : link.sourceMapId));
          return <li key={link.id}><span>{link.sourceMapId === selected.id ? "To" : "From"} {other?.domainName}: {other?.name} · {link.label}</span>
            {link.sourceMapId === selected.id && selected.canLink && <button type="button" onClick={() => openExisting(link)}>Edit link</button>}</li>;
        })}</ul>}
      </section>}
    </>}
    <p id="landscape-explanation" className="landscape-footnote">Links describe handoffs between processes. They do not grant access or change case routing.</p>
    <dialog ref={dialogRef} className="landscape-dialog" onClose={() => setEditing(null)} aria-label="Link a process">
      {selectedSource && editing && <form onSubmit={save}><div className="landscape-dialog-heading"><h2>{editing === "new" ? "Link a process" : "Edit handoff"}</h2>
        <button type="button" aria-label="Close" onClick={() => setEditing(null)}>×</button></div>
        <div className="landscape-dialog-body"><label>Source<input readOnly value={`${selectedSource.name} · ${selectedSource.domainName}`} /></label>
          {editing === "new" && aiAvailable && <div className="landscape-ai-suggest">
            <label>Describe the handoff for AI <textarea rows={2} maxLength={1000} value={aiDescription}
              onChange={(event) => setAiDescription(event.target.value)} placeholder="Optional: what moves from this process?" /></label>
            <button type="button" className="button button-secondary" onClick={suggestHandoff} disabled={busy}>
              {busy ? "Suggesting…" : "Suggest target and label"}</button>
            {aiSuggestion && <p role="status"><strong>AI proposal:</strong> {aiSuggestion.reason}
              {aiSuggestion.question && <> {aiSuggestion.question}</>}</p>}
          </div>}
          <label>Target department<select value={initial.maps.find((map) => map.id === targetId)?.domainId ?? ""}
            onChange={(event) => setTargetId(dialogTargets.find((map) => map.domainId === event.target.value)?.id ?? "")}
            disabled={editing !== "new"}>{[...new Map(dialogTargets.map((map) => [map.domainId, map.domainName])).entries()]
              .map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></label>
          <label>Target process<select value={targetId} onChange={(event) => setTargetId(event.target.value)} disabled={editing !== "new"}>
            {dialogTargets.filter((map) => map.domainId === initial.maps.find((item) => item.id === targetId)?.domainId)
              .map((map) => <option key={map.id} value={map.id}>{map.name}</option>)}</select></label>
          <label>Handoff label<input value={label} minLength={2} maxLength={100} required
            onChange={(event) => setLabel(event.target.value)} placeholder="What moves to this process?" /></label>
          <p>A link describes a handoff. It does not grant access.</p>
          {error && <p className="notice error" role="alert">{error}</p>}</div>
        <div className="landscape-dialog-actions">{editing !== "new" && <button type="button" className="landscape-remove"
          disabled={busy} onClick={remove}>Remove link</button>}
          <button type="button" className="button button-secondary" onClick={() => setEditing(null)}>Cancel</button>
          <button type="submit" className="button button-primary" disabled={busy || !targetId || label.trim().length < 2}>
            {busy ? "Saving…" : "Save link"}</button></div></form>}
    </dialog>
  </div>;
}
