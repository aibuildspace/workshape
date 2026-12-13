"use client";

import { useEffect, useRef, useState, type SetStateAction } from "react";
import {
  Background, Controls, Handle, MarkerType, Position, ReactFlow, useNodesState, useReactFlow,
  type Connection, type Edge, type Node, type NodeProps, type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { DepartmentMap } from "@/lib/department-process-maps";
import { mapReviewFindings, type MapReviewTarget } from "@/lib/department-map-review";
import { changeMapHistory, initialMapHistory } from "@/lib/department-map-history";
import { AdjacentBoxControl, type AddAdjacentBox, type AdjacentKind, type Side } from "./process-map-adjacent-box";
import { ProcessMapProposal } from "./process-map-proposal";
import { ProcessMapSteps } from "./process-map-steps";
import { useUnsavedDraftWarning } from "./use-unsaved-draft-warning";

type Step = DepartmentMap["steps"][number];
type MapView = "text" | "canvas";
type SettingsField = "label" | "type" | "next";
type Source = { id: string; kind: string; name: string; description: string };
type Detail = { id: string | null; department: { name: string; description: string }; sources: Source[];
  map: DepartmentMap | null; revision: number; approvedVersion: number | null;
  approvedRevision: number | null; canApprove: boolean };
type ProcessNode = Node<{ step: Step; active: boolean; canAdd: boolean; focusLabel: boolean;
  addAdjacent: AddAdjacentBox;
  labelFocused: () => void;
  select: (id: string) => void; update: (id: string, patch: Partial<Step>, group?: string) => void;
  endGroup: () => void; openSettings: (id: string) => void }, "process">;
const kinds = ["start", "action", "decision", "end"] as const;

function newStepLabel(steps: Step[], kind: Step["kind"]) {
  const base = kind === "start" ? "Start" : kind === "action" ? "New action" : kind === "decision" ? "Decision" : "Outcome";
  let label = base;
  let number = 2;
  while (steps.some((step) => step.label.trim().toLowerCase() === label.toLowerCase())) label = base + " " + number++;
  return label;
}

function ProcessBox({ data, positionAbsoluteX, positionAbsoluteY, width, height }: NodeProps<ProcessNode>) {
  const { step, active, canAdd, focusLabel, labelFocused, addAdjacent, select, update, endGroup, openSettings } = data;
  const flow = useReactFlow<ProcessNode>();
  const [label, setLabel] = useState(step.label);
  const labelRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (document.activeElement !== labelRef.current) setLabel(step.label);
  }, [step.label]);
  useEffect(() => {
    if (!focusLabel || !width || !height) return;
    const frame = window.requestAnimationFrame(() => {
      const input = labelRef.current;
      const box = input?.closest(".process-board-box")?.getBoundingClientRect();
      const canvas = input?.closest(".process-board-canvas")?.getBoundingClientRect();
      if (!input || !box || !canvas) return;
      const zoom = flow.getZoom();
      const editingZoom = canvas.width < 560 ? Math.max(0.8, zoom) : zoom;
      if (editingZoom !== zoom || box.left < canvas.left + 32 || box.right > canvas.right - 32 ||
        box.top < canvas.top + 12 || box.bottom > canvas.bottom - 12) {
        void flow.setCenter(positionAbsoluteX + width / 2, positionAbsoluteY + height / 2, { zoom: editingZoom });
      }
      input.focus({ preventScroll: true });
      input.select();
      labelFocused();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [flow, focusLabel, labelFocused, positionAbsoluteX, positionAbsoluteY, width, height]);
  return <div className={"process-board-box kind-" + step.kind + (active ? " is-selected" : "")}>
    <Handle type="target" position={Position.Left} aria-hidden="true" />
    {step.kind !== "start" && <AdjacentBoxControl step={step} side="before" disabled={!canAdd} onAdd={addAdjacent} />}
    {step.kind !== "end" && <AdjacentBoxControl step={step} side="after" disabled={!canAdd} onAdd={addAdjacent} />}
    <div className="process-board-box-body">
      <div className="process-board-box-top"><small>{step.kind}</small>
        <button type="button" className="process-board-settings-button nodrag nopan"
          aria-label={"Settings for " + step.label} title="Box settings"
          onClick={(event) => { event.stopPropagation(); openSettings(step.id); }}>···</button></div>
      <input ref={labelRef} className="process-board-label nodrag nopan"
        aria-label={"Label for " + (step.label || "untitled box")} value={label} maxLength={100}
        onFocus={() => select(step.id)}
        onKeyDown={(event) => event.stopPropagation()}
        onChange={(event) => { setLabel(event.target.value); update(step.id, { label: event.target.value }, "step:" + step.id + ":label"); }}
        onBlur={endGroup} />
      {step.owner && <span className="process-board-owner">{step.owner}</span>}
    </div>
    <Handle type="source" position={Position.Right} aria-hidden="true" />
  </div>;
}
const nodeTypes = { process: ProcessBox };

function ProcessCanvas({ nodes, edges, validConnection, onConnect, onMove, onSelectStep, onSelectConnection, onPaneClick,
  viewport, onViewportChange }: {
  nodes: ProcessNode[]; edges: Edge[]; validConnection: (value: Connection | Edge) => boolean;
  onConnect: (value: Connection) => void; onMove: (positions: Map<string, ProcessNode["position"]>) => void;
  onSelectStep: (id: string) => void; onSelectConnection: (index: number) => void; onPaneClick: () => void;
  viewport: Viewport | undefined; onViewportChange: (value: Viewport) => void;
}) {
  const [flowNodes, setFlowNodes, onFlowNodesChange] = useNodesState<ProcessNode>(nodes);
  useEffect(() => {
    setFlowNodes((current) => {
      const selected = new Set(current.filter((node) => node.selected).map((node) => node.id));
      return nodes.map((node) => ({ ...node, selected: selected.has(node.id) }));
    });
  }, [nodes, setFlowNodes]);
  return <ReactFlow nodes={flowNodes} edges={edges} nodeTypes={nodeTypes} fitView={!viewport} defaultViewport={viewport}
    fitViewOptions={{ padding: 0.15, maxZoom: 1 }} minZoom={0.2} maxZoom={2}
    onNodesChange={(changes) => {
      onFlowNodesChange(changes);
      const positions = new Map<string, ProcessNode["position"]>();
      for (const change of changes) {
        if (change.type === "position" && change.position && change.dragging === false) positions.set(change.id, change.position);
      }
      if (positions.size) onMove(positions);
    }} isValidConnection={validConnection}
    onConnect={onConnect}
    onNodeClick={(_, node) => onSelectStep(node.id)}
    onEdgeClick={(_, edge) => onSelectConnection(Number(edge.id))}
    onPaneClick={onPaneClick} onMoveEnd={(_, value) => onViewportChange(value)} deleteKeyCode={null}>
    <Background gap={22} size={1.2} color="#dce2e8" /><Controls showInteractive={false} />
  </ReactFlow>;
}

export function DepartmentProcessMapEditor({ domainId, initial, aiAvailable, actorId }: {
  domainId: string; initial: Detail; aiAvailable: boolean; actorId: string;
}) {
  const startingMap: DepartmentMap = initial.map ?? {
    name: "New process", purpose: "", steps: [], connections: [], questions: [],
  };
  const [history, setHistory] = useState(() => initialMapHistory(startingMap));
  const map = history.present;
  const [viewportView, setViewportView] = useState<MapView | null>(null);
  const [viewPreference, setViewPreference] = useState<MapView | null>(null);
  const view = viewPreference ?? viewportView ?? "auto";
  const textView = view === "text";
  const [mapId, setMapId] = useState(initial.id);
  const [saved, setSaved] = useState(JSON.stringify(startingMap));
  const [revision, setRevision] = useState(initial.revision);
  const [approvedVersion, setApprovedVersion] = useState(initial.approvedVersion);
  const [approvedRevision, setApprovedRevision] = useState(initial.approvedRevision);
  const [selection, setSelection] = useState<{ kind: "step"; id: string } | { kind: "connection"; index: number } | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [canvasVersion, setCanvasVersion] = useState(0);
  const [canvasViewport, setCanvasViewport] = useState<Viewport>();
  const [settingsStepId, setSettingsStepId] = useState<string | null>(null);
  const [settingsLink, setSettingsLink] = useState({ to: "", label: "", error: "" });
  const settingsDialog = useRef<HTMLDialogElement>(null);
  const settingsLabel = useRef<HTMLInputElement>(null);
  const settingsType = useRef<HTMLSelectElement>(null);
  const settingsNextBox = useRef<HTMLSelectElement>(null);
  const settingsFocus = useRef<SettingsField | null>(null);
  const board = useRef<HTMLDivElement>(null);
  const addBoxButton = useRef<HTMLButtonElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const linkCondition = useRef<HTMLInputElement>(null);
  const removeLinkButton = useRef<HTMLButtonElement>(null);
  const textHeading = useRef<HTMLHeadingElement>(null);
  const outlineFrom = useRef<HTMLSelectElement>(null);
  const outlineTo = useRef<HTMLSelectElement>(null);
  const questionsHeading = useRef<HTMLHeadingElement>(null);
  const [overlay, setOverlay] = useState<"review" | "ai" | null>(!initial.id && aiAvailable ? "ai" : null);
  const suggestionDescription = useRef<HTMLTextAreaElement>(null);
  const [description, setDescription] = useState("");
  const [proposal, setProposal] = useState<DepartmentMap | null>(null);
  const [connection, setConnection] = useState({ from: "", to: "", label: "" });
  const [outlineError, setOutlineError] = useState("");
  const [pending, setPending] = useState<"saving" | "approving" | "suggesting" | null>(null);
  const busy = pending !== null;
  const canAddAdjacent = !busy && map.steps.length < 30 && map.connections.length < 60;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const dirty = JSON.stringify(map) !== saved;
  useUnsavedDraftWarning(dirty);
  const reviewIssues = mapReviewFindings(map);
  const reviewCount = reviewIssues.length + map.questions.length;
  const isApproved = approvedRevision === revision && !dirty;
  const selectedConnectionIndex = selection?.kind === "connection" ? selection.index : -1;
  const selectedConnection = map.connections[selectedConnectionIndex];
  const settingsStep = map.steps.find((step) => step.id === settingsStepId);
  const incomingDecisionPaths = settingsStep ? map.connections.flatMap((edge, index) => {
    const from = map.steps.find((step) => step.id === edge.from);
    return edge.to === settingsStep.id && from?.kind === "decision" ? [{ edge, index, from }] : [];
  }) : [];
  const outgoingDecisionPaths = settingsStep?.kind === "decision" ? map.connections.flatMap((edge, index) =>
    edge.from === settingsStep.id ? [{ edge, index, to: map.steps.find((step) => step.id === edge.to) }] : []) : [];
  useEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const update = () => setViewportView(media.matches ? "text" : "canvas");
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  useEffect(() => {
    if (initial.id || !aiAvailable) return;
    try {
      const key = `workshape-ai-map-draft:${actorId}`;
      const value = JSON.parse(sessionStorage.getItem(key) ?? "null") as { domainId?: string; description?: string } | null;
      if (value?.domainId === domainId && value.description) { setDescription(value.description); sessionStorage.removeItem(key); }
    } catch { /* Start with an empty AI description. */ }
  }, [actorId, aiAvailable, domainId, initial.id]);
  useEffect(() => {
    const dialog = settingsDialog.current;
    if (!dialog) return;
    if (settingsStepId && !dialog.open) {
      if (settingsFocus.current === "label") {
        board.current?.querySelector<HTMLButtonElement>(`[data-text-box="${settingsStepId}"]`)?.focus();
      }
      dialog.showModal();
      if (settingsFocus.current === "label") {
        settingsLabel.current?.focus();
        settingsLabel.current?.select();
      } else if (settingsFocus.current === "next") settingsNextBox.current?.focus();
      else if (settingsFocus.current === "type") settingsType.current?.focus();
    }
    if (!settingsStepId && dialog.open) dialog.close();
  }, [settingsStepId]);
  const nodes: ProcessNode[] = map.steps.map((step, index) => ({ id: step.id, type: "process",
    position: step.position ?? { x: (index % 4) * 280, y: Math.floor(index / 4) * 175 },
    data: { step, active: selection?.kind === "step" && selection.id === step.id,
      canAdd: canAddAdjacent,
      focusLabel: focusId === step.id, labelFocused: () => setFocusId(null),
      addAdjacent, select: (id) => { setSelection({ kind: "step", id }); setOverlay(null); },
      update: updateStep, endGroup: endHistoryGroup,
      openSettings: openBoxSettings },
  }));
  const edges: Edge[] = map.connections.map((edge, index) => ({ id: String(index),
    source: edge.from, target: edge.to, label: edge.label || undefined, type: "smoothstep",
    ariaLabel: `${linkName(index)}${edge.label ? ` · ${edge.label}` : ""}`,
    markerEnd: { type: MarkerType.ArrowClosed },
    style: { stroke: selectedConnection === edge ? "#286653" : "#8b98a7", strokeWidth: selectedConnection === edge ? 2.5 : 1.7 },
  }));

  function setMap(update: SetStateAction<DepartmentMap>, group?: string) {
    setNotice("");
    setHistory((current) => changeMapHistory(current, { type: "edit", update, group }));
  }
  function endHistoryGroup() {
    setHistory((current) => changeMapHistory(current, { type: "end-group" }));
  }
  function undo() {
    setHistory((current) => changeMapHistory(current, { type: "undo" }));
    if (selection?.kind === "connection") setSelection(null);
    setError(""); setNotice("");
  }
  function redo() {
    setHistory((current) => changeMapHistory(current, { type: "redo" }));
    if (selection?.kind === "connection") setSelection(null);
    setError(""); setNotice("");
  }
  function openBoxSettings(id: string, field: SettingsField | null = null) {
    setSelection({ kind: "step", id });
    if (!field) setOverlay(null);
    settingsFocus.current = field;
    setSettingsLink({ to: "", label: "", error: "" });
    setSettingsStepId(id);
  }
  function linkName(index: number) {
    const edge = map.connections[index];
    return `${map.steps.find((step) => step.id === edge.from)?.label || "Untitled box"} → ${
      map.steps.find((step) => step.id === edge.to)?.label || "Untitled box"}`;
  }
  function openLinkDetails(index: number, field: "condition" | "remove" = "condition") {
    setSelection({ kind: "connection", index });
    setOverlay((current) => current === "review" ? current : null);
    if (!textView) board.current?.scrollIntoView({ block: "nearest" });
    window.requestAnimationFrame(() => (field === "remove" ? removeLinkButton : linkCondition).current?.focus());
  }
  function closeLinkDetails(removed = false) {
    setSelection(null);
    if (overlay === "review") reviewHeading.current?.focus();
    else if (textView && selectedConnection) {
      const returnTo = removed ? `[data-text-box="${selectedConnection.from}"]` : `[data-text-link="${selectedConnectionIndex}"]`;
      board.current?.querySelector<HTMLButtonElement>(returnTo)?.focus();
    }
  }
  function switchView(next: MapView) {
    setViewPreference(next);
    setFocusId(null);
  }
  function reviewTargetLabel(target: MapReviewTarget) {
    if (target.kind === "link") return `${target.field === "remove" ? "Inspect link" : "Edit condition"} · ${linkName(target.index)}`;
    const label = map.steps.find((step) => step.id === target.id)?.label || "Untitled box";
    if (target.kind === "box") return `Open box settings · ${label}`;
    return target.endpoint === "to" ? `Link to ${label}` : `Link from ${label}`;
  }
  function openReviewTarget(target: MapReviewTarget) {
    if (target.kind === "box") openBoxSettings(target.id, target.field);
    else if (target.kind === "link") openLinkDetails(target.index, target.field);
    else {
      setSelection(null);
      setConnection({ from: "", to: "", label: "", [target.endpoint]: target.id });
      setOutlineError("");
      switchView("text");
      window.requestAnimationFrame(() => (target.endpoint === "to" ? outlineFrom : outlineTo).current?.focus());
    }
  }

  function updateStep(id: string, patch: Partial<Step>, group?: string) {
    setMap((current) => ({ ...current, steps: current.steps.map((step) => step.id === id ? { ...step, ...patch } : step) }), group);
  }
  function updateConnectionLabel(index: number, label: string) {
    setMap((current) => ({ ...current, connections: current.connections.map((edge, i) =>
      i === index ? { ...edge, label } : edge) }), `connection:${index}:label`);
  }
  function focusNewBox(id: string) {
    if (textView) openBoxSettings(id, "label");
    else setFocusId(id);
  }
  function addStep() {
    if (map.steps.length >= 30) { setError("A map can have up to 30 boxes."); return; }
    let number = map.steps.length + 1;
    while (map.steps.some((step) => step.id === `step_${number}`)) number++;
    const id = `step_${number}`;
    const kind = map.steps.length ? "action" : "start";
    setMap((current) => ({ ...current, steps: [...current.steps, {
      id, kind, label: newStepLabel(current.steps, kind), owner: "", detail: "", sourceIds: [],
      position: { x: (current.steps.length % 4) * 280, y: Math.floor(current.steps.length / 4) * 175 },
    }] }));
    setSelection({ kind: "step", id }); setOverlay(null); setError(""); focusNewBox(id);
  }
  function addNext(from: string, kind: "action" | "decision" | "end") {
    const parent = map.steps.find((step) => step.id === from);
    if (!parent || parent.kind === "end") return;
    if (map.steps.length >= 30 || map.connections.length >= 60) {
      setError("A map can have up to 30 boxes and 60 links."); return;
    }
    let number = map.steps.length + 1;
    while (map.steps.some((step) => step.id === `step_${number}`)) number++;
    const id = `step_${number}`;
    const parentPosition = nodes.find((node) => node.id === from)!.position;
    const branches = map.connections.filter((edge) => edge.from === from).length;
    const position = { x: parentPosition.x + 300, y: parentPosition.y + branches * 160 };
    while (nodes.some((node) => Math.abs(node.position.x - position.x) < 220 &&
      Math.abs(node.position.y - position.y) < 130)) position.y += 160;
    position.x = Math.min(10000, position.x);
    position.y = Math.min(10000, position.y);
    setMap((current) => ({ ...current,
      steps: [...current.steps, { id, kind, label: newStepLabel(current.steps, kind),
        owner: "", detail: "", sourceIds: [], position }],
      connections: [...current.connections, { from, to: id, label: "" }],
    }));
    setSelection({ kind: "step", id }); setOverlay(null); setError(""); focusNewBox(id);
  }
  function addBefore(to: string, kind: "action" | "decision") {
    const target = map.steps.find((step) => step.id === to);
    if (!target || target.kind === "start") return;
    if (map.steps.length >= 30 || map.connections.length >= 60) {
      setError("A map can have up to 30 boxes and 60 links."); return;
    }
    let number = map.steps.length + 1;
    while (map.steps.some((step) => step.id === `step_${number}`)) number++;
    const id = `step_${number}`;
    const targetPosition = nodes.find((node) => node.id === to)!.position;
    const position = { x: Math.max(-10000, targetPosition.x - 300), y: targetPosition.y };
    const leftIsOccupied = nodes.some((node) => Math.abs(node.position.x - position.x) < 220 &&
      Math.abs(node.position.y - position.y) < 130);
    const shiftRight = leftIsOccupied && nodes.every((node) =>
      node.position.x < targetPosition.x || node.position.x <= 9700);
    if (shiftRight) position.x = targetPosition.x;
    else if (leftIsOccupied) {
      const freeY = Array.from({ length: nodes.length * 2 + 2 }, (_, index) =>
        targetPosition.y + (index % 2 ? -1 : 1) * Math.ceil(index / 2) * 160).find((y) =>
        y >= -10000 && y <= 10000 && !nodes.some((node) =>
          Math.abs(node.position.x - position.x) < 220 && Math.abs(node.position.y - y) < 130));
      if (freeY !== undefined) position.y = freeY;
    }
    setMap((current) => ({ ...current,
      steps: [...current.steps.map((step) => {
        const point = nodes.find((node) => node.id === step.id)!.position;
        return shiftRight && point.x >= targetPosition.x
          ? { ...step, position: { x: point.x + 300, y: point.y } } : step;
      }),
        { id, kind, label: newStepLabel(current.steps, kind),
        owner: "", detail: "", sourceIds: [], position }],
      connections: [...current.connections.map((edge) => edge.to === to ? { ...edge, to: id } : edge),
        { from: id, to, label: "" }],
    }));
    setSelection({ kind: "step", id }); setOverlay(null); setError(""); focusNewBox(id);
  }
  function addAdjacent(id: string, side: Side, kind: AdjacentKind) {
    if (side === "before") {
      if (kind !== "end") addBefore(id, kind);
    } else addNext(id, kind);
  }
  function removeStep(id: string) {
    setMap((current) => ({ ...current, steps: current.steps.filter((step) => step.id !== id),
      connections: current.connections.filter((edge) => edge.from !== id && edge.to !== id) }));
    setSelection(null); setSettingsStepId(null);
  }
  function validConnection(value: Connection | Edge) {
    return value.source !== value.target && !!map.steps.find((step) => step.id === value.source) &&
      !!map.steps.find((step) => step.id === value.target) &&
      !map.connections.some((edge) => edge.from === value.source && edge.to === value.target && !edge.label);
  }
  function addConnection(from: string, to: string, label: string, showError: (message: string) => void = setError) {
    if (map.connections.length >= 60) { showError("A map can have up to 60 links."); return false; }
    if (!from || !to || from === to || !map.steps.some((step) => step.id === from) ||
      !map.steps.some((step) => step.id === to)) {
      showError("Choose two different boxes."); return false;
    }
    if (map.connections.some((edge) => edge.from === from && edge.to === to && edge.label.trim() === label.trim())) {
      showError("This link already exists. Choose a different box or enter a different condition."); return false;
    }
    const index = map.connections.length;
    setMap((current) => ({ ...current, connections: [...current.connections, { from, to, label }] }));
    setSelection({ kind: "connection", index });
    setOverlay((current) => current === "review" ? current : null);
    setError("");
    return true;
  }
  function commitNodePositions(positions: Map<string, ProcessNode["position"]>) {
    setMap((current) => ({ ...current, steps: current.steps.map((step) => {
      const position = positions.get(step.id);
      if (!position) return step;
      return { ...step, position: { x: Math.max(-10000, Math.min(10000, position.x)),
        y: Math.max(-10000, Math.min(10000, position.y)) } };
    }) }));
  }
  async function save() {
    setPending("saving"); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/department-map/${domainId}`, { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "save", mapId, revision, map }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "Could not save the process."); return; }
      setMapId(result.id); setRevision(result.revision); setSaved(JSON.stringify(map)); setNotice("Process draft saved.");
      if (!mapId) window.history.replaceState(null, "", `/modules/${domainId}/maps/${result.id}${window.location.search}`);
    } catch { setError("Could not save the process. Your changes are still here."); }
    finally { setPending(null); }
  }
  async function approve() {
    if (!mapId) return;
    setPending("approving"); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/department-map/${domainId}`, { method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "approve", mapId, revision }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "Could not approve the process."); return; }
      setApprovedVersion(result.version); setApprovedRevision(revision);
      setNotice(`Version ${result.version} approved for AI context.`);
    } catch { setError("Could not approve the process. Try again."); }
    finally { setPending(null); }
  }
  async function suggest() {
    setPending("suggesting"); setError(""); setNotice(""); setProposal(null);
    try {
      const response = await fetch(`/api/department-map/${domainId}/suggest`, { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ description, mapId, revision }) });
      const result = await response.json();
      if (!response.ok) { setError(result.error ?? "Could not suggest a process."); return; }
      setProposal(result.map as DepartmentMap);
    } catch { setError("Could not suggest a process. Continue manually or try again."); }
    finally { setPending(null); }
  }

  const linkDetails = selectedConnection && overlay !== "ai" && <section
    className={overlay === "review" || textView ? "process-board-review-link" : "process-board-edge-editor"} aria-label="Link details">
    <div className="process-board-edge-head"><strong>{linkName(selectedConnectionIndex)}</strong>
      <button type="button" aria-label="Close link details" onClick={() => closeLinkDetails()}>×</button></div>
    <label>Condition or handoff<input ref={linkCondition} value={selectedConnection.label} maxLength={100}
      onChange={(event) => updateConnectionLabel(selectedConnectionIndex, event.target.value)} onBlur={endHistoryGroup} /></label>
    <button ref={removeLinkButton} type="button" className="process-board-remove-link" onClick={() => {
      setMap((current) => ({ ...current, connections: current.connections.filter((_, index) => index !== selectedConnectionIndex) }));
      closeLinkDetails(true);
    }}>Remove link</button>
  </section>;

  const suggestionForm = <div className="process-suggestion-form">
    <p className="muted">AI sees this draft and the department’s published apps, tools, and objects.</p>
    <label>Describe the flow or improvement<textarea ref={suggestionDescription} value={description} rows={5} minLength={12} maxLength={6000}
      onChange={(event) => setDescription(event.target.value)} /></label>
    <button type="button" className="button button-secondary" disabled={busy || description.trim().length < 12 || dirty}
      onClick={suggest}>{pending === "suggesting" ? "Working…" : map.steps.length ? "Suggest improvements" : "Draft process"}</button>
    {dirty && <p className="muted">Save current changes before requesting a suggestion.</p>}
  </div>;

  return <><div ref={board} className="process-board" data-view={view}>
    <h1 className="sr-only">{map.name.trim() || "Process map"}</h1>
    <div className="process-board-toolbar">
      <div className="process-board-identity"><span className="process-board-eyebrow">Process map</span>
        <div className="process-board-title-row"><input className="process-board-name" aria-label="Process name" title={map.name || "Process name"} value={map.name}
          maxLength={100} onChange={(event) => { const value = event.target.value;
            setMap((current) => ({ ...current, name: value }), "map:name"); }} onBlur={endHistoryGroup} />
          <span className="process-board-state">{approvedVersion
            ? `Approved v${approvedVersion}${dirty ? " · Unsaved changes" : !isApproved ? " · Newer draft" : ""}`
            : dirty ? "Unsaved draft" : mapId ? "Saved draft" : "New draft"}</span></div>
        <input className="process-board-purpose" aria-label="Process purpose" title={map.purpose || "Add a purpose"} placeholder="Add a purpose" value={map.purpose}
          maxLength={1000} onChange={(event) => { const value = event.target.value;
            setMap((current) => ({ ...current, purpose: value }), "map:purpose"); }} onBlur={endHistoryGroup} /></div>
      <div className="process-board-toolbar-actions" role="group" aria-label="Process map actions" tabIndex={0}>
        <div className="process-board-tool-group process-board-view-switch" role="group" aria-label="Process map view">
          <button type="button" className="process-board-tool" aria-pressed={textView} onClick={() => switchView("text")}>Text view</button>
          <button type="button" className="process-board-tool" aria-pressed={view === "canvas"} onClick={() => switchView("canvas")}>Canvas</button>
        </div>
        <div className="process-board-tool-group" role="group" aria-label="Edit the process map">
          <button ref={addBoxButton} className="process-board-tool process-board-tool-add" type="button" onClick={addStep}
            disabled={busy || map.steps.length >= 30}><span aria-hidden="true">＋</span> Add box</button>
          <button className="process-board-tool process-board-icon-tool" type="button" onClick={undo}
            disabled={busy || !history.past.length} aria-label="Undo last edit" title="Undo"><span aria-hidden="true">↶</span></button>
          <button className="process-board-tool process-board-icon-tool" type="button" onClick={redo}
            disabled={busy || !history.future.length} aria-label="Redo last edit" title="Redo"><span aria-hidden="true">↷</span></button>
        </div>
        <div className="process-board-tool-group" role="group" aria-label="Process options">
          <button ref={reviewButton} className="process-board-tool" type="button" aria-expanded={overlay === "review"}
            aria-controls={overlay === "review" ? "process-board-review" : undefined} onClick={() => {
              setSelection(null);
              if (overlay === "review") setOverlay(null);
              else { setOverlay("review"); window.requestAnimationFrame(() => reviewHeading.current?.focus()); }
            }}>Review{reviewCount > 0 && <span className="process-board-count">{reviewCount}</span>}</button>
          {aiAvailable && <button className="process-board-tool" type="button" aria-pressed={overlay === "ai"}
            onClick={() => { setSelection(null); setOverlay(overlay === "ai" ? null : "ai"); }}>Suggest</button>}
        </div>
        <div className="process-board-save-actions">
          <button className="process-board-save" type="button" disabled={busy || !dirty} onClick={save}>
            {pending === "saving" ? "Saving draft…" : "Save draft"}</button>
          {initial.canApprove && <button className="process-board-approve" type="button"
            disabled={busy || dirty || !mapId || isApproved || reviewCount > 0}
            title={reviewCount ? "Resolve review items before approval" : dirty ? "Save the draft before approval" : undefined}
            onClick={approve}>{pending === "approving" ? "Approving…" : "Approve for AI context"}</button>}
        </div>
      </div>
    </div>
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="process-board-layout">
      {view !== "text" && <div className="process-board-canvas" role="region" aria-label="Process whiteboard">
        {view === "canvas" && <ProcessCanvas key={canvasVersion} nodes={nodes} edges={edges} validConnection={validConnection}
          viewport={canvasViewport} onViewportChange={(value) => { if (map.steps.length) setCanvasViewport(value); }}
          onConnect={(value) => addConnection(value.source, value.target, "")}
          onMove={commitNodePositions}
          onSelectStep={(id) => { setSelection({ kind: "step", id }); setOverlay(null); }}
          onSelectConnection={(index) => { setSelection({ kind: "connection", index }); setOverlay(null); }}
          onPaneClick={() => { setSelection(null); setOverlay(null); }} />}
        {!map.steps.length && <div className="process-board-empty"><span className="process-board-empty-symbol" aria-hidden="true">▤</span>
          <strong>Start a process map</strong><p>{aiAvailable ? "Describe the process for an AI draft, or add boxes yourself." :
            "Select a box or move your pointer over it to reveal the arrows for adding steps."}</p>
          <button type="button" onClick={addStep}>Add start box</button></div>}
        {!overlay && linkDetails}
      </div>}
      {overlay && <section className="process-board-overlay" id={overlay === "review" ? "process-board-review" : undefined}
        aria-label={overlay === "ai" ? "Process suggestions" : "Process review"}>
        <div className="process-board-overlay-head">
          {overlay === "ai" ? <h2>Suggest a flow</h2> : <h2 ref={reviewHeading} tabIndex={-1}>Review process</h2>}
          <button type="button" aria-label={overlay === "ai" ? "Close suggestions" : "Close review"} onClick={() => {
            setSelection(null);
            setOverlay(null);
            if (overlay === "review") reviewButton.current?.focus();
          }}>×</button></div>
        {overlay === "ai" ? <>
          {proposal ? <details className="process-suggestion-request"><summary>Revise suggestion request</summary>
            {suggestionForm}</details> : suggestionForm}
          <span className="sr-only" role="status">{proposal ? "Proposal ready to review." : ""}</span>
          {proposal && <ProcessMapProposal current={map} proposed={proposal} sources={initial.sources}
            onApply={() => {
              setCanvasViewport(undefined);
              setMap(proposal); setCanvasVersion((version) => version + 1);
              setProposal(null); setSelection(null); setOverlay(null);
              setNotice("AI proposal applied to the draft. Review and save it when ready.");
              reviewButton.current?.focus();
            }} onDismiss={() => {
              setProposal(null);
              window.requestAnimationFrame(() => suggestionDescription.current?.focus());
            }} />}
        </> : <>
          {linkDetails}
          {reviewIssues.length > 0 && <ul className="process-board-review-list">
            {reviewIssues.map((issue, index) => <li key={`${issue.message}:${index}`}>
              <span>{issue.summary ?? issue.message}</span>
              {issue.targets.length > 0 && <div className="process-board-review-actions">
                {issue.targets.map((target) => <button key={target.kind === "link" ? target.index : target.id}
                  type="button" className="process-board-review-action" onClick={() => openReviewTarget(target)}>{reviewTargetLabel(target)}</button>)}
              </div>}
            </li>)}
          </ul>}
          {reviewIssues.some((issue) => issue.targets.length === 0) && <button type="button" className="process-board-review-action"
            onClick={() => {
              if (map.steps.length) { switchView("text"); window.requestAnimationFrame(() => textHeading.current?.focus()); }
              else addBoxButton.current?.focus();
            }}>{map.steps.length ? "Go to box settings in Text view" : "Go to Add box"}</button>}
          {map.questions.length > 0 && <button type="button" className="process-board-review-action"
            onClick={() => questionsHeading.current?.focus()}>Review unresolved questions ({map.questions.length})</button>}
          {!reviewCount && <p className="process-board-ready">{isApproved ? `Version ${approvedVersion} is approved for AI context.` :
            dirty || !mapId ? "Save this draft before it can be approved for AI context." :
            initial.canApprove ? "The saved draft is ready to approve for AI context." : "A department admin can approve this saved draft for AI context."}</p>}
        </>}
      </section>}
      {view !== "canvas" && <section className="process-board-text" aria-labelledby="process-board-text-heading">
        <h2 ref={textHeading} id="process-board-text-heading" tabIndex={-1}>Process steps</h2>
        {map.steps.length ? <ProcessMapSteps map={map} canAdd={canAddAdjacent} onAdd={addAdjacent} onSettings={openBoxSettings}
          onLink={openLinkDetails} selectedLink={selectedConnectionIndex} linkDetails={!overlay ? linkDetails : null} /> :
          <p className="muted">Use Add box to start the process.</p>}
        {map.steps.length > 1 && <form className="process-board-outline-link-form" onSubmit={(event) => {
          event.preventDefault();
          if (!addConnection(connection.from, connection.to, connection.label, setOutlineError)) return;
          setConnection({ from: "", to: "", label: "" }); setOutlineError("");
          openLinkDetails(map.connections.length);
        }}><h3>Link boxes by name</h3>
          <label>From<select ref={outlineFrom} value={connection.from} onChange={(event) => {
            setConnection({ ...connection, from: event.target.value }); setOutlineError("");
          }}>
            <option value="">Choose box</option>{map.steps.filter((step) => step.kind !== "end").map((step) =>
              <option key={step.id} value={step.id}>{step.label || "Untitled box"}</option>)}</select></label>
          <label>To<select ref={outlineTo} value={connection.to} onChange={(event) => {
            setConnection({ ...connection, to: event.target.value }); setOutlineError("");
          }}>
            <option value="">Choose box</option>{map.steps.filter((step) => step.kind !== "start").map((step) =>
              <option key={step.id} value={step.id}>{step.label || "Untitled box"}</option>)}</select></label>
          <label>Condition or handoff<input value={connection.label} maxLength={100}
            onChange={(event) => { setConnection({ ...connection, label: event.target.value }); setOutlineError(""); }} /></label>
          <button type="submit" className="button button-secondary" disabled={!connection.from || !connection.to}>Add link</button>
          {outlineError && <p className="notice error" role="alert">{outlineError}</p>}
        </form>}
      </section>}
    </div>
    <dialog ref={settingsDialog} className="process-board-settings-dialog" aria-label="Box settings"
      onClose={() => {
        setSettingsStepId(null);
        if (overlay === "review" && document.activeElement === document.body) reviewHeading.current?.focus();
      }}>
      {settingsStep && <>
        <div className="process-board-dialog-header"><div><span>Box settings</span><h2>{settingsStep.label || "Untitled box"}</h2></div>
          <button type="button" aria-label="Close box settings" onClick={() => setSettingsStepId(null)}>×</button></div>
        <div className="process-board-dialog-content">
          <label>Box label<input ref={settingsLabel} value={settingsStep.label} maxLength={100}
            onChange={(event) => updateStep(settingsStep.id, { label: event.target.value }, `step:${settingsStep.id}:label`)}
            onBlur={endHistoryGroup} /></label>
          <div className="process-board-dialog-grid"><label>Type<select ref={settingsType} value={settingsStep.kind}
            onChange={(event) => updateStep(settingsStep.id, { kind: event.target.value as Step["kind"] })}>
            {kinds.map((kind) => <option key={kind} value={kind}>{kind}</option>)}</select></label>
            <label>Owner or team<input value={settingsStep.owner} maxLength={100} placeholder="Who owns this step?"
              onChange={(event) => updateStep(settingsStep.id, { owner: event.target.value }, `step:${settingsStep.id}:owner`)}
              onBlur={endHistoryGroup} /></label></div>
          <label>What happens<textarea value={settingsStep.detail} rows={4} maxLength={500}
            placeholder="Describe the activity or decision" onChange={(event) =>
              updateStep(settingsStep.id, { detail: event.target.value }, `step:${settingsStep.id}:detail`)}
            onBlur={endHistoryGroup} /></label>
          {(incomingDecisionPaths.length > 0 || settingsStep.kind === "decision") && <div className="process-board-dialog-section">
            <h3>Paths</h3>{incomingDecisionPaths.map(({ edge, index, from }) => <label key={`in:${index}`}>
              From {from.label}<input aria-label={`Condition from ${from.label} to ${settingsStep.label}`}
                value={edge.label} maxLength={100} placeholder="Path condition"
                onChange={(event) => updateConnectionLabel(index, event.target.value)} onBlur={endHistoryGroup} /></label>)}
            {settingsStep.kind === "decision" && <>
              {outgoingDecisionPaths.map(({ edge, index, to }) => <label key={`out:${index}`}>
                To {to?.label ?? "Unknown box"}<input aria-label={`Condition from ${settingsStep.label} to ${to?.label ?? "unknown box"}`}
                  value={edge.label} maxLength={100} placeholder="Yes, No, or another condition"
                  onChange={(event) => updateConnectionLabel(index, event.target.value)} onBlur={endHistoryGroup} /></label>)}
              {outgoingDecisionPaths.length < 2 && <p>Add another box after this decision or link an existing box.</p>}</>}
          </div>}
          <div className="process-board-dialog-section"><h3>Linked resources</h3>
            {settingsStep.sourceIds.length > 0 && <div className="process-board-dialog-chips">{settingsStep.sourceIds.map((id) =>
              <button key={id} type="button" onClick={() => updateStep(settingsStep.id,
                { sourceIds: settingsStep.sourceIds.filter((sourceId) => sourceId !== id) })}>
                {initial.sources.find((source) => source.id === id)?.name ?? "Unavailable source"} ×</button>)}</div>}
            {settingsStep.sourceIds.length < 5 && <label>Add resource<select value="" onChange={(event) => event.target.value &&
              updateStep(settingsStep.id, { sourceIds: [...settingsStep.sourceIds, event.target.value] })}>
              <option value="">Choose a resource</option>{initial.sources.filter((source) => !settingsStep.sourceIds.includes(source.id)).map((source) =>
                <option key={source.id} value={source.id}>{source.kind}: {source.name}</option>)}</select></label>}
          </div>
          {settingsStep.kind !== "end" && map.steps.length > 1 && <div className="process-board-dialog-section">
            <h3>Link an existing box</h3><div className="process-board-dialog-link"><label>Next box<select ref={settingsNextBox} value={settingsLink.to}
              onChange={(event) => setSettingsLink({ ...settingsLink, to: event.target.value, error: "" })}>
              <option value="">Choose box</option>{map.steps.filter((step) => step.id !== settingsStep.id && step.kind !== "start").map((step) =>
                <option key={step.id} value={step.id}>{step.label}</option>)}</select></label>
              <label>Condition<input value={settingsLink.label} maxLength={100} placeholder="Optional"
                onChange={(event) => setSettingsLink({ ...settingsLink, label: event.target.value, error: "" })} /></label>
              <button type="button" className="button button-secondary" disabled={!settingsLink.to || map.connections.length >= 60}
                onClick={() => {
                  if (addConnection(settingsStep.id, settingsLink.to, settingsLink.label,
                    (error) => setSettingsLink((current) => ({ ...current, error })))) setSettingsStepId(null);
                }}>Add link</button></div>
            {settingsLink.error && <div className="notice error" role="alert">{settingsLink.error}</div>}
          </div>}
        </div>
        <div className="process-board-dialog-footer"><div className="process-board-dialog-move"><span>Move</span>
          {([ ["left", -80, 0], ["right", 80, 0], ["up", 0, -80], ["down", 0, 80] ] as const).map(([direction, dx, dy]) =>
            <button key={direction} type="button" aria-label={`Move ${settingsStep.label} ${direction}`} onClick={() => {
              const point = nodes.find((node) => node.id === settingsStep.id)!.position;
              commitNodePositions(new Map([[settingsStep.id, { x: point.x + dx, y: point.y + dy }]]));
            }}>{direction === "left" ? "←" : direction === "right" ? "→" : direction === "up" ? "↑" : "↓"}</button>)}</div>
          <button type="button" className="process-board-dialog-remove" onClick={() => removeStep(settingsStep.id)}>Remove box</button></div>
      </>}
    </dialog>
  </div>
    {map.questions.length > 0 && <section className="process-board-questions"><h2 ref={questionsHeading} tabIndex={-1}>Questions to resolve before approval</h2>
      <ul>{map.questions.map((question, index) => <li key={`${question}:${index}`}><span>{question}</span>
        <button type="button" className="button button-text" onClick={() => setMap((current) => ({ ...current,
          questions: current.questions.filter((_, i) => i !== index) }))}>Mark resolved</button></li>)}</ul></section>}
  </>;
}
