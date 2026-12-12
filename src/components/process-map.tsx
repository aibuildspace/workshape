"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import {
  Background, Controls, Handle, MarkerType, Position, ReactFlow,
  type Connection, type Edge, type Node, type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { changeProcessLink } from "../../app/actions";
import { appRegisterResourceHref, type AppRegisterSelection } from "@/lib/app-register";

type Process = { id: string; name: string; purpose: string; ownerName: string; version: number; canEdit: boolean };
type ProcessLink = { sourceId: string; targetId: string };
type ProcessNode = Node<{
  process: Process;
  active: boolean;
  choose: (id: string) => void;
}, "process">;

function MapNode({ data: { process, active, choose } }: NodeProps<ProcessNode>) {
  return <div className={active ? "process-map-node process-map-node-active" : "process-map-node"}>
    <Handle type="target" position={Position.Left} aria-hidden="true" />
    <div className="process-map-drag-handle" aria-hidden="true">⋮⋮ <span>Drag to arrange</span></div>
    <button className="nodrag nopan" type="button" aria-pressed={active} onClick={() => choose(process.id)}>
      <strong>{process.name}</strong><small>Version {process.version}</small>
    </button>
    <Handle type="source" position={Position.Right} isConnectableStart={process.canEdit}
      className={process.canEdit ? undefined : "process-map-passive-handle"} aria-hidden="true" />
  </div>;
}

const nodeTypes = { process: MapNode };
const layoutKey = "workshape-process-map-layout:v1";
type Point = { x: number; y: number };

export function ProcessMap({ processes, links, initialSelectedId, canSubmit, aiAvailable, registerFilters }: {
  processes: Process[]; links: ProcessLink[]; initialSelectedId?: string; canSubmit: boolean; aiAvailable: boolean;
  registerFilters: AppRegisterSelection;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [selectedId, setSelectedId] = useState(initialSelectedId);
  const [targetId, setTargetId] = useState("");
  const [positions, setPositions] = useState<Record<string, Point>>({});
  const [selectedLink, setSelectedLink] = useState<ProcessLink>();
  const [aiSuggestions, setAiSuggestions] = useState<{ sourceId: string; targetId: string; reason: string }[]>();
  const [aiPending, setAiPending] = useState(false);
  const [aiError, setAiError] = useState("");
  const [feedback, setFeedback] = useState<{ kind: "error" | "success"; message: string }>();
  const byId = new Map(processes.map((item) => [item.id, item]));
  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem("workshape-link-suggestions") ?? "null") as
        { recommendations?: { sourceId: string; targetId: string; reason: string }[] } | null;
      if (!Array.isArray(saved?.recommendations)) return;
      const ids = new Set(processes.map((item) => item.id));
      setAiSuggestions(saved.recommendations.filter((item) => ids.has(item.sourceId) && ids.has(item.targetId)));
    } catch { /* Recommendations can be requested again. */ }
  }, [processes]);
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(layoutKey) ?? "{}");
      if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
      const valid: Record<string, Point> = {};
      for (const [id, point] of Object.entries(saved)) {
        if (!point || typeof point !== "object" || !("x" in point) || !("y" in point)) continue;
        if (typeof point.x === "number" && Number.isFinite(point.x) && typeof point.y === "number" && Number.isFinite(point.y))
          valid[id] = { x: point.x, y: point.y };
      }
      setPositions(valid);
    } catch { /* A corrupt local layout falls back to the default grid. */ }
  }, []);
  const selected = byId.get(selectedId ?? "") ?? processes.find((item) => item.canEdit) ?? processes[0];
  if (!selected) return <div className="empty"><h2>No published apps yet</h2></div>;

  const outgoing = links.filter((link) => link.sourceId === selected.id);
  const incoming = links.filter((link) => link.targetId === selected.id);
  const linked = new Set(outgoing.map((link) => link.targetId));
  const choices = processes.filter((item) => item.id !== selected.id && !linked.has(item.id));
  const canConnect = processes.length > 1 && processes.some((item) => item.canEdit);
  const columns = Math.min(3, Math.ceil(Math.sqrt(processes.length)));
  const canvasHeight = Math.min(840, Math.max(580, Math.ceil(processes.length / columns) * 160 + 140));

  async function suggestLinks() {
    setAiPending(true); setAiError("");
    try {
      const response = await fetch("/api/app-links", { method: "POST" });
      const result = await response.json();
      if (!response.ok) { setAiError(result.error ?? "Could not find suggestions."); return; }
      setAiSuggestions(result.recommendations ?? []);
      try { sessionStorage.setItem("workshape-link-suggestions", JSON.stringify(result)); } catch { /* Keep suggestions in memory. */ }
    } catch { setAiError("Could not find suggestions. Try again later."); }
    finally { setAiPending(false); }
  }

  function choose(id: string) {
    if (pending || id === selected.id) return;
    setSelectedId(id);
    setTargetId("");
    setSelectedLink(undefined);
    setFeedback(undefined);
  }

  const nodes: ProcessNode[] = processes.map((item, index) => ({
    id: item.id, type: "process", dragHandle: ".process-map-drag-handle", data: { process: item, active: item.id === selected.id, choose },
    position: positions[item.id] ?? { x: (index % columns) * 260, y: Math.floor(index / columns) * 142 },
  }));
  function saveLayout(id: string, position: Point) {
    const next = { ...positions, [id]: position };
    setPositions(next);
    try { localStorage.setItem(layoutKey, JSON.stringify(next)); } catch { /* Layout remains usable for this visit. */ }
  }

  function resetLayout() {
    setPositions({});
    try { localStorage.removeItem(layoutKey); } catch { /* Layout remains usable for this visit. */ }
  }

  const edges: Edge[] = links.map((link) => {
    const highlighted = link.sourceId === selected.id || link.targetId === selected.id;
    const color = highlighted ? "#006a5e" : "#829993";
    return {
      id: link.sourceId + ":" + link.targetId, source: link.sourceId, target: link.targetId,
      ariaLabel: `${byId.get(link.sourceId)?.name} followed by ${byId.get(link.targetId)?.name}`,
      type: "smoothstep", markerEnd: { type: MarkerType.ArrowClosed, color },
      style: { stroke: color, strokeWidth: highlighted ? 2 : 1.5 },
    };
  });

  function update(source: string, target: string, operation: "link" | "unlink") {
    if (pending || !target) return;
    setFeedback(undefined);
    startTransition(async () => {
      try {
        const result = await changeProcessLink({ sourceId: source, targetId: target, operation });
        if (result.error) {
          setFeedback({ kind: "error", message: result.error });
          return;
        }
        setSelectedId(source);
        setSelectedLink(undefined);
        setTargetId("");
        const message = operation === "link"
          ? result.changed ? "Link added." : "These processes are already linked."
          : "Link removed.";
        setFeedback({ kind: "success", message });
        setAiSuggestions((items) => items?.filter((item) => !(item.sourceId === source && item.targetId === target)));
        router.refresh();
      } catch {
        setFeedback({ kind: "error", message: "Could not update the link. Try again." });
      }
    });
  }

  function connect(connection: Connection) {
    update(connection.source, connection.target, "link");
  }

  return <div className="process-map">
    <div className="process-map-stage">
      <div className="process-map-canvas" role="region" aria-label="App diagram" style={{ height: canvasHeight }}>
        <ReactFlow nodes={nodes} edges={edges} nodeTypes={nodeTypes} fitView minZoom={0.2}
          fitViewOptions={{ padding: 0.18, maxZoom: 1 }} nodesDraggable nodesConnectable={canConnect && !pending}
          elementsSelectable={false} nodesFocusable edgesFocusable deleteKeyCode={null} zoomOnScroll={false} zoomOnPinch panOnDrag preventScrolling={false}
          isValidConnection={(item) => item.source !== item.target && Boolean(byId.get(item.source)?.canEdit)}
          onConnect={connect} onNodesChange={(changes) => {
            const updated = changes.applyTo(nodes);
            setPositions((current) => ({ ...current, ...Object.fromEntries(updated.map((node) => [node.id, node.position])) }));
          }} onNodeDragStop={(_, node) => saveLayout(node.id, node.position)}
          onEdgeClick={(_, edge) => { setSelectedLink({ sourceId: edge.source, targetId: edge.target }); setSelectedId(edge.source); }}>
          <Background gap={20} color="#d5e0dd" size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      <div className="process-map-footer"><p className="process-map-hint">Drag a process to arrange it. Select a line to inspect or remove its link. Drag the canvas to pan.</p>
        <button type="button" className="button button-text" onClick={resetLayout}>Reset layout</button></div>
    </div>
    <aside className="process-inspector" aria-label="Selected process">
      <label className="sr-only" htmlFor="map-process">Select process</label>
      <select id="map-process" value={selected.id} disabled={pending} onChange={(event) => choose(event.target.value)}>
        {processes.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <p className="process-meta">{selected.ownerName} · Version {selected.version}</p>
      <p className="process-map-purpose">{selected.purpose}</p>
      <div className="process-map-arrange" aria-label={`Arrange ${selected.name}`}>
        <span>Arrange on map</span>
        <div className="button-group">
          {([ ["left", -80, 0], ["right", 80, 0], ["up", 0, -80], ["down", 0, 80] ] as const).map(([direction, dx, dy]) =>
            <button key={direction} type="button" className="button button-secondary" aria-label={`Move ${selected.name} ${direction}`}
              onClick={() => {
                const index = processes.findIndex((item) => item.id === selected.id);
                const point = positions[selected.id] ?? { x: (index % columns) * 260, y: Math.floor(index / columns) * 142 };
                saveLayout(selected.id, { x: point.x + dx, y: point.y + dy });
              }}>{direction === "left" ? "←" : direction === "right" ? "→" : direction === "up" ? "↑" : "↓"}</button>)}
        </div>
      </div>
      <div className="process-row-actions">
        <Link className="button button-secondary"
          href={appRegisterResourceHref(`/processes/${selected.id}/request`, registerFilters, "app-map")}>{canSubmit ? "Start request" : "View form"}</Link>
        {selected.canEdit && <Link className="button button-text"
          href={appRegisterResourceHref(`/processes/${selected.id}/edit`, registerFilters, "app-map")}>Edit</Link>}
      </div>

      {selectedLink && links.some((link) => link.sourceId === selectedLink.sourceId && link.targetId === selectedLink.targetId) &&
        <section className="process-connections process-selected-link" aria-label="Selected link">
          <h2>Selected link</h2><p>{byId.get(selectedLink.sourceId)?.name} → {byId.get(selectedLink.targetId)?.name}</p>
          {byId.get(selectedLink.sourceId)?.canEdit && <button type="button" className="button button-secondary"
            disabled={pending} onClick={() => update(selectedLink.sourceId, selectedLink.targetId, "unlink")}>Remove link</button>}
        </section>}
      <section className="process-connections" aria-labelledby="next-processes-heading">
        <h2 id="next-processes-heading">Suggested after approval</h2>
        {outgoing.length ? <ul>{outgoing.map(({ targetId: target }) => <li key={target}>
          <button type="button" className="process-related" onClick={() => choose(target)} disabled={pending}>{byId.get(target)?.name}</button>
          {selected.canEdit && <button type="button" className="button button-text" disabled={pending}
            onClick={() => update(selected.id, target, "unlink")} aria-label={`Remove link to ${byId.get(target)?.name}`}>Remove</button>}
        </li>)}</ul> : <p className="muted">{selected.canEdit && processes.length === 1 ? "Publish a second app to add a link." : "No next app linked."}</p>}
        {selected.canEdit && choices.length > 0 && <form className="process-link-form" onSubmit={(event) => {
          event.preventDefault();
          update(selected.id, targetId, "link");
        }}>
          <label className="sr-only" htmlFor="map-next-process">Next app</label>
          <select id="map-next-process" value={targetId} required disabled={pending} onChange={(event) => setTargetId(event.target.value)}>
            <option value="">Choose next app</option>
            {choices.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <button className="button button-secondary" disabled={pending || !targetId}>Add link</button>
        </form>}
        {feedback && <p className={`process-map-feedback ${feedback.kind}`} role={feedback.kind === "error" ? "alert" : "status"}>{feedback.message}</p>}
      </section>

      {aiAvailable && processes.length > 1 && <section className="process-connections process-ai-suggestions" aria-labelledby="process-ai-heading">
        <h2 id="process-ai-heading">AI recommendations</h2>
        <p className="muted">Based on published app names and purposes. Review each link before adding it.</p>
        <button type="button" className="button button-secondary" onClick={suggestLinks} disabled={aiPending}>
          {aiPending ? "Finding suggestions…" : aiSuggestions ? "Refresh suggestions" : "Find suggestions"}</button>
        {aiError && <p className="notice error" role="alert">{aiError}</p>}
        {aiSuggestions && <ul className="process-ai-list">{aiSuggestions.filter((item) => item.sourceId === selected.id &&
          !linked.has(item.targetId)).map((item) => <li key={item.targetId}>
            <div><strong>{byId.get(item.targetId)?.name}</strong><p>{item.reason}</p></div>
            {selected.canEdit && <button type="button" className="button button-secondary" disabled={pending}
              onClick={() => update(selected.id, item.targetId, "link")}>Add link</button>}
          </li>)}</ul>}
        {aiSuggestions && !aiSuggestions.some((item) => item.sourceId === selected.id && !linked.has(item.targetId)) &&
          <p className="muted">No new link suggested for this process.</p>}
      </section>}

      {incoming.length > 0 && <section className="process-connections" aria-labelledby="previous-processes-heading">
        <h2 id="previous-processes-heading">Suggested by</h2>
        <ul>{incoming.map(({ sourceId: source }) => <li key={source}>
          <button type="button" className="process-related" onClick={() => choose(source)} disabled={pending}>{byId.get(source)?.name}</button>
          {byId.get(source)?.canEdit && <button type="button" className="button button-text" disabled={pending}
            onClick={() => update(source, selected.id, "unlink")} aria-label={`Remove link from ${byId.get(source)?.name}`}>Remove</button>}
        </li>)}</ul>
      </section>}
    </aside>
  </div>;
}
