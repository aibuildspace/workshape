"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { arrangeMap, freePosition, mapColumn, mapOrder, mapRow, placeMissingSteps } from "@/lib/map-layout";
import { mapEdges, mapEdgeTypes } from "./process-map-edges";
import { ChevronLeft, ChevronRight, Files, LayoutGrid, Link2, ListChecks, ListOrdered, Maximize, MessagesSquare, Minus, MoreHorizontal, Pencil, Play, Plus, Redo2, Sparkles, Undo2, Unlink, Workflow, X } from "lucide-react";
import { MapDocuments } from "./map-documents";
import type { MapSuggestion } from "./map-attachments";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type ReactNode, type SetStateAction } from "react";
import { takeMapBrief } from "./map-draft-link";
import {
  Background, ControlButton, Controls, Handle, Position, ReactFlow, useNodesInitialized, useNodesState, useReactFlow, useViewport,
  type Connection, type Edge, type Node, type NodeProps, type Viewport,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import type { DepartmentMap } from "@/lib/department-process-maps";
import { mapReviewFindings, type MapReviewTarget } from "@/lib/department-map-review";
import { changeMapHistory, initialMapHistory } from "@/lib/department-map-history";
import { AdjacentBoxControl, type AddAdjacentBox, type AdjacentKind, type Side } from "./process-map-adjacent-box";
import { ProcessMapChat, useProcessMapChat } from "./process-map-chat";
import { ProcessMapSteps, StepResources, type StepResource } from "./process-map-steps";
import { useUnsavedDraftWarning } from "./use-unsaved-draft-warning";

type Step = DepartmentMap["steps"][number];
type MapView = "text" | "canvas";
type SettingsField = "label" | "type" | "next";
type Source = { id: string; kind: string; name: string; description: string; href?: string };
export type MapDetail = { id: string | null; department: { name: string; description: string }; sources: Source[];
  map: DepartmentMap | null; revision: number; approvedVersion: number | null;
  approvedRevision: number | null; canApprove: boolean };
type CardData = { step: Step; number: number };
type PreviewData = CardData & { resourceNames: string[] };
type ProcessNode = Node<CardData & { resourceNames: string[]; active: boolean; firstStep: boolean; canAdd: boolean; focusLabel: boolean;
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

function StepCard({ step, number, active, arrows, actions, children }: CardData & {
  active: boolean; arrows?: ReactNode; actions?: ReactNode; children: ReactNode;
}) {
  return <div className={"process-board-box kind-" + step.kind + (active ? " is-selected" : "")}>
    <Handle type="target" position={Position.Left} isConnectable={!!actions && step.kind !== "start"} aria-hidden="true" />
    {arrows}
    <div className="process-board-box-body">
      <div className="process-board-box-top">
        <small><b>{number}</b>{step.kind}</small>
        {actions}
      </div>
      {children}
      {step.owner && <span className="process-board-owner" title={step.owner}>{step.owner}</span>}
    </div>
    <Handle type="source" position={Position.Right} isConnectable={!!actions && step.kind !== "end"} aria-hidden="true" />
  </div>;
}

function PreviewBox({ data, selected }: NodeProps<Node<PreviewData>>) {
  const { resourceNames } = data;
  return <StepCard {...data} active={selected}>
    <strong className="process-board-label" title={data.step.label}>{data.step.label}</strong>
    {!!resourceNames.length && <span className="map-preview-resources" title={resourceNames.join(" · ")}>
      <Link2 aria-hidden="true" /><span>{resourceNames[0]}</span>
      {resourceNames.length > 1 && <b>+{resourceNames.length - 1}</b>}
    </span>}
  </StepCard>;
}

function ProcessBox({ data, positionAbsoluteX, positionAbsoluteY, width, height }: NodeProps<ProcessNode>) {
  const { step, active, canAdd, focusLabel, labelFocused, addAdjacent, select, update, endGroup, openSettings } = data;
  const flow = useReactFlow<ProcessNode>();
  const [label, setLabel] = useState(step.label);
  const labelRef = useRef<HTMLTextAreaElement>(null);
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
      const editingZoom = Math.max(0.85, zoom);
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
  return <StepCard step={step} number={data.number} active={active}
    arrows={<>
      {step.kind !== "start" && <AdjacentBoxControl step={step} side="before" disabled={!canAdd} onAdd={addAdjacent} />}
      {step.kind !== "end" && <AdjacentBoxControl step={step} side="after" firstStep={data.firstStep} disabled={!canAdd} onAdd={addAdjacent} />}
    </>}
    actions={<>
        <button type="button" className="process-board-settings-button nodrag nopan"
          aria-label={"Settings for " + step.label} title="Box settings"
          onClick={(event) => { event.stopPropagation(); openSettings(step.id); }}><MoreHorizontal /></button>
    </>}>
      <textarea rows={2} title={step.label} ref={labelRef} className="process-board-label nodrag nopan"
        aria-label={"Label for " + (step.label || "untitled box")} value={label} maxLength={100}
        onFocus={() => select(step.id)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.blur(); }
        }}
        onChange={(event) => { setLabel(event.target.value); update(step.id, { label: event.target.value }, "step:" + step.id + ":label"); }}
        onBlur={endGroup} />
        {data.resourceNames.length > 0 && <button className="map-box-links nodrag nopan" type="button"
          title={data.resourceNames.join(" · ")} aria-label={`Show resources for ${step.label}`} aria-expanded={active}
          onClick={(event) => {
            event.stopPropagation();
            select(step.id);
            const canvas = event.currentTarget.closest(".process-board-canvas");
            requestAnimationFrame(() => canvas?.querySelector<HTMLAnchorElement>(".map-step-resources a")?.focus({ preventScroll: true }));
          }}><Link2 /><span>{data.resourceNames[0]}</span>
          {data.resourceNames.length > 1 && <b>+{data.resourceNames.length - 1}</b>}</button>}
  </StepCard>;
}
const nodeTypes = { process: ProcessBox, preview: PreviewBox };
const fitOptions = { padding: { x: 36, y: 76 }, maxZoom: 1 };
const fitStep = (id: string) => ({ nodes: [{ id }], padding: 24, minZoom: .8, maxZoom: 1 });

function StepPicker({ map, activeId, jump }: { map: DepartmentMap; activeId?: string; jump: (id: string) => void }) {
  const { visited, boxes } = mapOrder(map);
  const steps = [...visited];
  const index = activeId ? steps.indexOf(activeId) : -1;
  return <div className="map-step-picker" role="group" aria-label="Navigate process steps">
    <button className="map-icon" type="button" aria-label="Previous step in outline" disabled={index <= 0}
      onClick={() => jump(steps[index - 1])}><ChevronLeft /></button>
    <label><ListOrdered />
      <select aria-label="Jump to step" value="" onChange={(event) => jump(event.target.value)}>
        <option value="" disabled>{index === -1 ? "Jump to step" : `Step ${index + 1} of ${steps.length}`}</option>
        {steps.map((id, i) => <option value={id} key={id}>{i + 1}. {boxes.get(id)?.label || "Untitled box"}</option>)}
      </select>
    </label>
    <button className="map-icon" type="button" aria-label="Next step in outline" disabled={index >= steps.length - 1}
      onClick={() => jump(steps[index + 1])}><ChevronRight /></button>
  </div>;
}

function MapControls() {
  const { zoom } = useViewport();
  const flow = useReactFlow();
  return <Controls position="bottom-right" orientation="horizontal" showZoom={false} showFitView={false} showInteractive={false}>
    <ControlButton title="Zoom out" aria-label="Zoom out" disabled={zoom <= .05}
      onClick={() => void flow.zoomOut()}><Minus /></ControlButton>
    <ControlButton className="map-zoom" title="Reset to 100%" aria-label="Reset to 100%"
      onClick={() => void flow.zoomTo(1)}>{Math.round(zoom * 100)}%</ControlButton>
    <ControlButton title="Zoom in" aria-label="Zoom in" disabled={zoom >= 2}
      onClick={() => void flow.zoomIn()}><Plus /></ControlButton>
    <ControlButton title="Fit map" aria-label="Fit map" onClick={() => void flow.fitView(fitOptions)}><Maximize /></ControlButton>
  </Controls>;
}

// The canvas may be hidden while the file pane occupies a narrow screen.
// Fit only after the nodes and the visible canvas both have dimensions.
type CanvasFocus = { jump?: { id: string; instant?: boolean }; onJumpDone?: () => void };
function FitCanvas({ restored = false, jump, onJumpDone }: CanvasFocus & { restored?: boolean }) {
  const { fitView } = useReactFlow();
  const ready = useNodesInitialized();
  const marker = useRef<HTMLSpanElement>(null);
  // A fit during mount emits onMoveEnd before the files pane is measured.
  // Only a viewport supplied at mount is a user view that should be kept.
  const keepInitial = useRef(restored);
  const size = useRef<DOMRectReadOnly | null>(null);
  useEffect(() => {
    const canvas = marker.current?.closest(".process-board-canvas");
    if (!canvas || !ready) return;
    let frame = 0;
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const { width, height } = contentRect;
      cancelAnimationFrame(frame);
      if (!width || !height) return;
      const previous = size.current;
      if (!jump && (previous ? previous.width === width && previous.height === height : keepInitial.current)) {
        size.current = contentRect;
        return;
      }
      frame = requestAnimationFrame(() => {
        size.current = contentRect;
        if (!jump) { void fitView(fitOptions); return; }
        void fitView({ ...fitStep(jump.id),
          duration: jump.instant || matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 180 });
        onJumpDone?.();
      });
    });
    observer.observe(canvas);
    return () => { observer.disconnect(); cancelAnimationFrame(frame); };
  }, [fitView, jump, onJumpDone, ready]);
  return <span ref={marker} hidden />;
}

function ProposalCanvas({ map, comparing, sources }: { map: DepartmentMap; comparing: boolean; sources: Source[] }) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node<PreviewData>>([]);
  const [jump, setJump] = useState<{ id: string }>();
  const clearJump = useCallback(() => setJump(undefined), []);
  useEffect(() => {
    const { numbers } = mapOrder(map);
    const catalog = new Map(sources.map(({ id, name }) => [id, name]));
    const steps = placeMissingSteps(map).steps;
    setNodes((previous) => steps.map((step) => {
      const resourceNames = [...new Set(step.sourceIds)].map((id) => catalog.get(id) ?? "Unavailable resource");
      return { id: step.id, type: "preview", selected: previous.some((node) => node.id === step.id && node.selected),
        data: { step, number: numbers.get(step.id)!, resourceNames }, position: step.position!,
        ariaLabel: [step.label, ...resourceNames].join(" · ") };
    }));
  }, [map, sources, setNodes]);
  function focus(id: string) {
    setNodes((current) => current.map((node) => ({ ...node, selected: node.id === id })));
    setJump({ id });
  }
  return <div className="process-board-canvas map-proposal-canvas" role="region" aria-label={comparing ? "Current draft" : "Proposed process"}>
    <ReactFlow nodes={nodes} onNodesChange={onNodesChange}
      edges={mapEdges(map, nodes)} edgeTypes={mapEdgeTypes} nodeTypes={nodeTypes}
      fitView fitViewOptions={fitOptions} minZoom={0.05} maxZoom={2} nodesDraggable={false} nodesConnectable={false}
      onNodeClick={(_, node) => focus(node.id)} elementsSelectable={false} deleteKeyCode={null}>
      {/* React Flow already fits this keyed preview at mount. Only refit on a later resize or jump. */}
      <FitCanvas restored jump={jump} onJumpDone={clearJump} /><Background gap={22} size={1.2} color="#dce2e8" /><MapControls />
    </ReactFlow>
    {map.steps.length > 1 && <StepPicker map={map} activeId={nodes.find((node) => node.selected)?.id} jump={focus} />}
  </div>;
}

function ProcessCanvas({ map, nodes, selectedConnectionIndex, validConnection, onConnect, onMove, onSelectStep, onSelectConnection, onPaneClick,
  viewport, onViewportChange, jump, onJumpDone }: CanvasFocus & {
  map: DepartmentMap; nodes: ProcessNode[]; selectedConnectionIndex: number; validConnection: (value: Connection | Edge) => boolean;
  onConnect: (value: Connection) => void; onMove: (positions: Map<string, ProcessNode["position"]>) => void;
  onSelectStep: (id: string) => void; onSelectConnection: (index: number) => void; onPaneClick: () => void;
  viewport: Viewport | undefined; onViewportChange: (value: Viewport) => void;
}) {
  // React Flow queues another fit when its fitView prop turns true. Clearing
  // a completed step jump must never queue a second fit of the entire map.
  const [initialFit] = useState(() => viewport ? null : jump ? fitStep(jump.id) : fitOptions);
  const [flowNodes, setFlowNodes, onFlowNodesChange] = useNodesState<ProcessNode>(nodes);
  useEffect(() => {
    setFlowNodes((current) => {
      const previous = new Map(current.map((node) => [node.id, node]));
      return nodes.map((node) => {
        const existing = previous.get(node.id);
        return { ...node, measured: existing?.measured, selected: existing?.selected };
      });
    });
  }, [nodes, setFlowNodes]);
  const edges = mapEdges(map, flowNodes, { selected: selectedConnectionIndex, open: onSelectConnection });
  return <ReactFlow nodes={flowNodes} edges={edges} nodeTypes={nodeTypes} edgeTypes={mapEdgeTypes}
    fitView={!!initialFit} defaultViewport={viewport}
    fitViewOptions={initialFit ?? undefined} minZoom={0.05} maxZoom={2}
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
    <FitCanvas restored={!!viewport} jump={jump} onJumpDone={onJumpDone} />
    <Background gap={22} size={1.2} color="#dce2e8" /><MapControls />
  </ReactFlow>;
}

export function DepartmentProcessMapEditor({ domainId, initial, initialStep, aiAvailable, actorId, imported, suggestion, blank, onSaved, compose }: {
  domainId: string; initial: MapDetail; aiAvailable: boolean; actorId: string;
  compose: string | null;
  blank?: boolean; imported?: DepartmentMap; suggestion?: MapSuggestion; initialStep?: string | null;
  onSaved: (map: { id: string; name: string; purpose: string }) => void;
}) {
  const router = useRouter();
  // While the server-rendered board is unmeasured, CSS chooses the layout.
  const [roomy, setRoomy] = useState<boolean | null>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [fileError, setFileError] = useState("");
  const knownSources = new Set(initial.sources.map((item) => item.id));
  const missingSources = imported?.steps.some((step) => step.sourceIds.some((id) => !knownSources.has(id)));
  const startingMap: DepartmentMap = initial.map ?? {
    name: "New process", purpose: "", steps: [], connections: [], questions: [],
  };
  const [history, setHistory] = useState(() => initialMapHistory(imported ? {
    ...imported, steps: imported.steps.map((step) => ({ ...step, sourceIds: step.sourceIds.filter((id) => knownSources.has(id)) })),
  } : startingMap));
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
  const [selection, setSelection] = useState<{ kind: "step"; id: string } | { kind: "connection"; index: number; below?: boolean } | null>(
    initialStep ? { kind: "step", id: initialStep } : null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [jump, setJump] = useState<CanvasFocus["jump"]>(initialStep ? { id: initialStep, instant: true } : undefined);
  const clearJump = useCallback(() => setJump(undefined), []);
  const processName = useRef<HTMLInputElement>(null);
  const saveButton = useRef<HTMLButtonElement>(null);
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
  const [overlay, setOverlay] = useState<"review" | "ai" | null>(!initial.id && !imported && !blank && aiAvailable ? "ai" : null);
  const chatButton = useRef<HTMLButtonElement>(null);
  const [phonePreview, setPhonePreview] = useState(false);
  const [compareTurn, setCompareTurn] = useState<number>();
  const [connection, setConnection] = useState({ from: "", to: "", label: "" });
  const [outlineError, setOutlineError] = useState("");
  const [pending, setPending] = useState<"saving" | "approving" | null>(null);
  const dirty = JSON.stringify(map) !== saved;
  const chat = useProcessMapChat({ actorId, domainId, mapId, revision, map, dirty, suggestion });
  const { proposal } = chat;
  const busy = pending !== null || chat.sending;
  const canAddAdjacent = !busy && map.steps.length < 30 && map.connections.length < 60;
  const [error, setError] = useState("");
  const [notice, setNotice] = useState(imported ? (missingSources
    ? "Imported as a new draft. Links to unavailable resources were removed."
    : "Imported as a new draft. Review the steps and notes before saving.") :
    initialStep === null ? "The linked step is no longer on this map. Showing the full process." : "");
  useUnsavedDraftWarning(dirty || !!proposal || chat.sending || !!chat.message.trim() || !!chat.files.length);
  const receiveEdit = useEffectEvent((id: string) => {
    const brief = takeMapBrief(id, actorId);
    if (!brief || brief.mapId !== mapId || brief.domainId !== domainId) return;
    if (!aiAvailable) { setError("AI is unavailable. You can edit this map manually."); return; }
    if (dirty || busy || chat.message.trim() || chat.files.length) {
      setError("Finish your edits or unsent Map chat message before asking for improvements.");
      return;
    }
    setSelection(null);
    setOverlay("ai");
    setPhonePreview(false);
    setCompareTurn(undefined);
    chat.setMessage(brief.description);
    void chat.send(brief.description);
  });
  useEffect(() => {
    if (!compose) return;
    const frame = requestAnimationFrame(() => receiveEdit(compose));
    return () => cancelAnimationFrame(frame);
  }, [compose]);
  useLayoutEffect(() => {
    const element = board.current;
    if (!element) return;
    setRoomy(element.clientWidth >= 910);
    const observer = new ResizeObserver(([entry]) => setRoomy(entry.contentRect.width >= 910));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    function saveShortcut(event: KeyboardEvent) {
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== "s" || event.shiftKey || event.altKey ||
        event.isComposing || document.querySelector("dialog:modal") || !saveButton.current ||
        (event.target instanceof Element && event.target.closest(".ai-sidebar"))) return;
      event.preventDefault();
      if (!event.repeat) saveButton.current.click();
    }
    document.addEventListener("keydown", saveShortcut, true);
    return () => document.removeEventListener("keydown", saveShortcut, true);
  }, []);
  function showMap() {
    if (!roomy) setFilesOpen(false);
    setOverlay(null);
  }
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
  useLayoutEffect(() => {
    const media = window.matchMedia("(max-width: 640px)");
    const update = () => {
      setViewportView(media.matches ? "text" : "canvas");
      setCanvasViewport(undefined);
    };
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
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
  const byId = new Map(initial.sources.map((source) => [source.id, source]));
  const resources = new Map(map.steps.map((step) => [step.id, [...new Set(step.sourceIds)].flatMap((id): StepResource[] => {
    const source = byId.get(id);
    return source ? [source] : [];
  })]));
  const { numbers } = mapOrder(map);
  const nodes: ProcessNode[] = placeMissingSteps(map).steps.map((step) => ({ id: step.id, type: "process",
    position: step.position!, ariaLabel: step.label,
    data: { step, number: numbers.get(step.id)!, resourceNames: resources.get(step.id)?.map(source => source.name) ?? [], active: selection?.kind === "step" && selection.id === step.id,
      firstStep: map.steps.length === 1 && step.kind === "start", canAdd: canAddAdjacent,
      focusLabel: focusId === step.id, labelFocused: () => setFocusId(null),
      addAdjacent, select: (id) => { setSelection({ kind: "step", id }); setOverlay(null); },
      update: updateStep, endGroup: endHistoryGroup,
      openSettings: openBoxSettings },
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
    const canvas = board.current?.querySelector(".process-board-canvas");
    const link = canvas?.querySelector(`.react-flow__edge[data-id="${index}"]`)?.getBoundingClientRect();
    const bounds = canvas?.getBoundingClientRect();
    const below = link && bounds && link.top + link.height / 2 < bounds.top + bounds.height * .45;
    setSelection({ kind: "connection", index, below });
    setOverlay((current) => current === "review" ? current : null);
    if (!textView) board.current?.scrollIntoView({ block: "nearest" });
    window.requestAnimationFrame(() => (field === "remove" ? removeLinkButton : linkCondition).current?.focus());
  }
  function closeLinkDetails(removed = false) {
    endHistoryGroup();
    setSelection(null);
    if (overlay === "review") reviewHeading.current?.focus();
    else if (textView && selectedConnection) {
      const returnTo = removed ? `[data-text-box="${selectedConnection.from}"]` : `[data-text-link="${selectedConnectionIndex}"]`;
      board.current?.querySelector<HTMLButtonElement>(returnTo)?.focus();
    } else if (selectedConnection) {
      const returnTo = removed ? `.react-flow__node[data-id="${selectedConnection.from}"] .process-board-settings-button` :
        `.react-flow__edge[data-id="${selectedConnectionIndex}"]`;
      board.current?.querySelector<HTMLElement | SVGElement>(returnTo)?.focus({ preventScroll: true });
    }
  }
  function switchView(next: MapView) {
    if (!roomy) { setFilesOpen(false); setOverlay(null); }
    setViewPreference(next);
    setFocusId(null);
  }
  function jumpToStep(id: string) {
    setSelection({ kind: "step", id });
    switchView("canvas");
    setJump({ id });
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
    showMap();
    if (map.steps.length >= 30) { setError("A map can have up to 30 boxes."); return; }
    let number = map.steps.length + 1;
    while (map.steps.some((step) => step.id === `step_${number}`)) number++;
    const id = `step_${number}`;
    const kind = map.steps.length ? "action" : "start";
    setMap((current) => ({ ...current, steps: [...current.steps, {
      id, kind, label: newStepLabel(current.steps, kind), owner: "", detail: "", sourceIds: [],
      position: freePosition({ x: (current.steps.length % 3) * mapColumn, y: Math.floor(current.steps.length / 3) * mapRow },
        nodes.map((node) => node.position)),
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
    const position = freePosition({ x: parentPosition.x + mapColumn, y: parentPosition.y + branches * mapRow },
      nodes.map((node) => node.position));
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
    const left = { x: Math.max(-10000, targetPosition.x - mapColumn), y: targetPosition.y };
    const free = freePosition(left, nodes.map((node) => node.position));
    const shiftRight = free.y !== left.y && nodes.every((node) =>
      node.position.x < targetPosition.x || node.position.x <= 10000 - mapColumn);
    const position = shiftRight ? targetPosition : free;
    setMap((current) => ({ ...current,
      steps: [...current.steps.map((step) => {
        const point = nodes.find((node) => node.id === step.id)!.position;
        return shiftRight && point.x >= targetPosition.x
          ? { ...step, position: { x: point.x + mapColumn, y: point.y } } : step;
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
    return value.source !== value.target && map.steps.some((step) => step.id === value.source && step.kind !== "end") &&
      map.steps.some((step) => step.id === value.target && step.kind !== "start") &&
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
    openLinkDetails(index);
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
      setMapId(result.id); setRevision(result.revision); setSaved(JSON.stringify(map)); setNotice(result.fileError ? "" : "Draft and Markdown files saved.");
      setFileError(result.fileError ?? "");
      onSaved({ id: result.id, name: map.name, purpose: map.purpose });
      if (!initial.id && !result.fileError && board.current) {
        const href = `/modules/${domainId}/maps/${result.id}${window.location.pathname === "/maps" ? "" : window.location.search}`;
        router.replace(href, { scroll: false });
      }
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
  function closeChat() {
    setPhonePreview(false);
    setCompareTurn(undefined);
    setOverlay(null);
    requestAnimationFrame(() => chatButton.current?.focus());
  }

  function applyProposal() {
    if (!proposal || !chat.hasChanges || busy || chat.stale) return;
    setCanvasViewport(undefined);
    setMap(proposal);
    setCanvasVersion((version) => version + 1);
    chat.finish("Applied to draft");
    setError(""); setSelection(null); setPhonePreview(false); showMap();
    setNotice("Changes applied to your draft. Review and save when ready.");
    requestAnimationFrame(() => reviewButton.current?.focus());
  }

  const linkSource = map.steps.find((step) => step.id === selectedConnection?.from);
  const linkTarget = map.steps.find((step) => step.id === selectedConnection?.to);
  const decisionPath = linkSource?.kind === "decision";
  const linkWarning = selectedConnection && (decisionPath && !selectedConnection.label.trim()
    ? "Add a condition before approval."
    : map.connections.some((edge, index) => index !== selectedConnectionIndex && edge.from === selectedConnection.from &&
      (decisionPath ? edge.label.trim().toLowerCase() === selectedConnection.label.trim().toLowerCase() :
        edge.to === selectedConnection.to && edge.label.trim() === selectedConnection.label.trim()))
      ? "Use a different condition for each path." : "");
  const linkDetails = selectedConnection && overlay !== "ai" && <section
    className={overlay === "review" || textView ? "process-board-review-link" : "process-board-edge-editor"}
    aria-label="Link details" data-below={selection?.kind === "connection" && selection.below}
    onKeyDown={(event) => {
      if (event.nativeEvent.isComposing) return;
      if (event.key === "Escape" || (event.key === "Enter" && event.target === linkCondition.current)) {
        event.preventDefault();
        closeLinkDetails();
      }
    }}>
    <div className="process-board-edge-head">
      <dl>
        <dt>From</dt><dd>{linkSource?.label || "Untitled box"}</dd>
        <dt>To</dt><dd>{linkTarget?.label || "Untitled box"}</dd>
      </dl>
      <button type="button" className="map-icon" aria-label="Close link details" onClick={() => closeLinkDetails()}><X /></button>
    </div>
    <label>Condition or handoff<input ref={linkCondition} value={selectedConnection.label} maxLength={100}
      placeholder={decisionPath ? "Enter the path condition" : "Optional handoff"}
      aria-invalid={!!linkWarning} aria-describedby={linkWarning ? "map-link-warning" : undefined}
      onChange={(event) => updateConnectionLabel(selectedConnectionIndex, event.target.value)} onBlur={endHistoryGroup} /></label>
    {linkWarning && <p id="map-link-warning" role="status">{linkWarning}</p>}
    <div className="map-link-actions">
      <button ref={removeLinkButton} type="button" className="process-board-remove-link" onClick={() => {
        setMap((current) => ({ ...current, connections: current.connections.filter((_, index) => index !== selectedConnectionIndex) }));
        closeLinkDetails(true);
      }}><Unlink />Remove link</button>
      <button type="button" className="button button-primary" onClick={() => closeLinkDetails()}>Done</button>
    </div>
  </section>;

  const approveControl = initial.canApprove && <button className="process-board-approve" type="button"
    disabled={busy || dirty || !mapId || isApproved || reviewCount > 0}
    title={reviewCount ? "Resolve review items before approval" : dirty ? "Save the draft before approval" : undefined}
    onClick={approve}>{pending === "approving" ? "Approving…" : "Approve for AI context"}</button>;
  const preview = overlay === "ai" && proposal;
  const onlyCanvas = !!preview && roomy === false && phonePreview;
  const comparing = !!preview && !!roomy && compareTurn !== undefined && compareTurn === chat.previewTurn;
  const displayed = comparing ? map : preview;
  const activeId = selection?.kind === "step" ? selection.id : undefined;
  const activeStep = map.steps.find(({ id }) => id === activeId);
  const showingDraft = roomy !== false || (!filesOpen && !overlay);
  const aiLabel = proposal ? "View proposal" : map.steps.length ? "Improve with AI" : "Draft with AI";
  const canApproveNow = !dirty && mapId && !isApproved && !reviewCount;
  return <div ref={board} className="process-board" data-view={view} data-split={!onlyCanvas && (!!overlay || filesOpen)} data-chat={overlay === "ai"}
    data-wide={roomy ?? "auto"} inert={pending === "saving"}>
    <h1 className="sr-only">{displayed ? displayed.name : map.name.trim() || "Process map"}</h1>
    <div className="process-board-toolbar">
      {displayed ? <div className="map-preview-heading">
        <div><strong title={displayed.name}>{displayed.name}</strong>
          <p>{comparing ? "Current draft" : "Preview"} · {displayed.steps.length} {displayed.steps.length === 1 ? "step" : "steps"} · {displayed.questions.length} open {displayed.questions.length === 1 ? "question" : "questions"}</p></div>
        {roomy && map.steps.length > 0 && <span className="process-board-tool-group process-board-view-switch" role="group" aria-label="Compare map">
          <button className="process-board-tool" type="button" aria-pressed={comparing}
            onClick={() => setCompareTurn(chat.previewTurn)}>Current draft</button>
          <button className="process-board-tool" type="button" aria-pressed={!comparing}
            onClick={() => setCompareTurn(undefined)}>Preview</button>
        </span>}
        {roomy === false && <button className="process-board-tool" type="button"
          onClick={() => setPhonePreview(!phonePreview)}>{onlyCanvas ? <><MessagesSquare /> Chat</> : <><Workflow /> Map</>}</button>}
        <button className="process-board-save" type="button" disabled={busy || chat.stale || !chat.hasChanges} onClick={applyProposal}>Apply to draft</button>
      </div> : <>
      <div className="process-board-identity">
        <div className="process-board-title-row"><input ref={processName} className="process-board-name" aria-label="Process name" placeholder="Name this process" title={map.name || "Process name"} value={map.name}
          maxLength={100} onChange={(event) => { const value = event.target.value;
            setMap((current) => ({ ...current, name: value }), "map:name"); }} onBlur={endHistoryGroup} />
          <button className="map-icon map-rename" type="button" aria-label="Rename process" title="Rename process"
            onClick={() => { processName.current?.focus(); processName.current?.select(); }}><Pencil /></button>
          <span className="process-board-state">{approvedVersion
            ? `Approved v${approvedVersion}${dirty ? " · Unsaved changes" : !isApproved ? " · Newer draft" : ""}`
            : dirty ? "Unsaved draft" : mapId ? "Saved draft" : "New draft"}</span></div>
        <input className="process-board-purpose" aria-label="Process purpose" title={map.purpose || "Add a purpose"} placeholder="Add a purpose" value={map.purpose}
          maxLength={1000} onChange={(event) => { const value = event.target.value;
            setMap((current) => ({ ...current, purpose: value }), "map:purpose"); }} onBlur={endHistoryGroup} /></div>
      <div className="process-board-save-actions">
        {aiAvailable && <button ref={chatButton} className="process-board-tool map-suggest" type="button"
          aria-label={aiLabel} aria-expanded={overlay === "ai"} aria-controls={overlay === "ai" ? "map-chat" : undefined}
          onClick={() => {
            if (overlay === "ai") closeChat();
            else { setSelection(null); setOverlay("ai"); }
          }}>
          <Sparkles /><span>{aiLabel}</span><span className="map-ai-short">{proposal ? "Preview" : "AI"}</span>{chat.sending && <span className="map-chat-dot" aria-hidden="true" />}</button>}
        <button ref={saveButton} className="process-board-save" type="button" disabled={busy || (!dirty && !fileError)}
          onClick={save} aria-keyshortcuts="Control+S Meta+S" title="Save draft and Markdown files (⌘/Ctrl + S)">
          {pending === "saving" ? "Saving draft…" : "Save draft"}</button>
        {roomy !== false && canApproveNow && approveControl}
      </div>
      <div className="process-board-toolbar-actions" role="group" aria-label="Process map actions">
        <div className="process-board-tool-group process-board-view-switch" role="group" aria-label="Process map view">
          <button type="button" className="process-board-tool" aria-pressed={showingDraft && textView} onClick={() => { showMap(); switchView("text"); }}>Text view</button>
          <button type="button" className="process-board-tool" aria-pressed={showingDraft && view === "canvas"} onClick={() => { showMap(); switchView("canvas"); }}>Canvas</button>
        </div>
        <div className="process-board-tool-group" role="group" aria-label="Edit the process map">
          <button ref={addBoxButton} className="process-board-tool process-board-tool-add" type="button" onClick={addStep}
            aria-label="Add box" title={map.steps.length ? "Add an unlinked box" : "Add a start box"} disabled={busy || map.steps.length >= 30}><Plus /><span className="map-add-label">Add box</span></button>
          {map.steps.length > 1 && <button type="button" className="process-board-tool process-board-icon-tool" title="Arrange boxes"
            aria-label="Arrange boxes" disabled={busy} onClick={() => {
              setMap(arrangeMap); setCanvasViewport(undefined); setCanvasVersion((version) => version + 1);
              showMap(); switchView("canvas");
            }}><LayoutGrid /></button>}
          <button className="process-board-tool process-board-icon-tool" type="button" onClick={undo}
            disabled={busy || !history.past.length} aria-label="Undo last edit" title="Undo"><Undo2 /></button>
          <button className="process-board-tool process-board-icon-tool" type="button" onClick={redo}
            disabled={busy || !history.future.length} aria-label="Redo last edit" title="Redo"><Redo2 /></button>
        </div>
        <div className="process-board-tool-group" role="group" aria-label="Process options">
          {mapId && !dirty && <Link href={`/maps/${mapId}/runs`} className="process-board-tool map-run-link" aria-label="Run process" title="Health check and process runs"><Play /> Run</Link>}
          <button type="button" className="process-board-tool" aria-pressed={!overlay && filesOpen}
            onClick={() => { setFilesOpen(!!overlay || !filesOpen); setOverlay(null); }}><Files /> Files</button>
          {(map.steps.length > 0 || map.questions.length > 0) && <button ref={reviewButton} className="process-board-tool" type="button" aria-expanded={overlay === "review"}
            aria-controls={overlay === "review" ? "process-board-review" : undefined} onClick={() => {
              setSelection(null);
              if (overlay === "review") setOverlay(null);
              else { setOverlay("review"); window.requestAnimationFrame(() => reviewHeading.current?.focus()); }
            }}><ListChecks /> Review{reviewCount > 0 && <span className="process-board-count">{reviewCount}</span>}</button>}
        </div>
      </div>
      </>}
    </div>
    {fileError && <p className="notice error" role="alert">{fileError}</p>}
    {error && <p className="notice error" role="alert">{error}</p>}
    {notice && <p className="notice" role="status">{notice}</p>}
    <div className="map-workbench">
      {!overlay && filesOpen && <MapDocuments map={map} domainId={domainId} mapId={mapId} revision={revision}
        activeId={activeId} onEditStep={openBoxSettings} onFocusStep={jumpToStep}
        dirty={dirty} sources={initial.sources} onClose={() => setFilesOpen(false)}
        onEdit={(notes) => setMap((current) => ({ ...current, notes }), "map:notes")} onBlur={endHistoryGroup} />}
      {overlay === "ai" && !onlyCanvas && <ProcessMapChat chat={chat} current={map} sources={initial.sources}
        onClose={closeChat} onPreviewEdit={() => setCompareTurn(undefined)} onDismiss={() => { chat.finish("Proposal dismissed"); setPhonePreview(false); }} />}
      {overlay === "review" && <section className="process-board-overlay" id="process-board-review" aria-label="Process review">
        <div className="process-board-overlay-head">
          <h2 ref={reviewHeading} tabIndex={-1}>Review process</h2>
          <button type="button" aria-label="Close review" onClick={() => {
            setSelection(null); setOverlay(null); reviewButton.current?.focus();
          }}>×</button></div>
          {linkDetails}
          {mapId && !dirty ? <Link href={`/maps/${mapId}/runs`} className="text-link">Health check and runs →</Link> :
            <p className="muted">Save the draft to check its health and prepare a run.</p>}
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
          {map.questions.length > 0 && <section className="process-board-questions"><h3>Needs your input</h3>
            <ul>{map.questions.map((question, index) => <li key={`${question}:${index}`}><span>{question}</span>
              <div className="process-board-review-actions">
                {aiAvailable && !chat.blocked && !proposal && <button type="button" className="process-board-review-action"
                  disabled={busy} onClick={() => { chat.setQuestion(question); setSelection(null); setOverlay("ai"); }}>Reply in chat</button>}
                <button type="button" className="process-board-review-action" onClick={() => {
                  setMap((current) => ({ ...current, questions: current.questions.filter((_, i) => i !== index) }));
                  reviewHeading.current?.focus();
                }}>Mark resolved</button>
              </div></li>)}</ul></section>}
          {!reviewCount && <p className="process-board-ready">{isApproved ? `Version ${approvedVersion} is approved for AI context.` :
            dirty || !mapId ? "Save this draft before it can be approved for AI context." :
            initial.canApprove ? "The saved draft is ready to approve for AI context." : "A department admin can approve this saved draft for AI context."}</p>}
          {(!roomy || !canApproveNow) && !isApproved && approveControl}
      </section>}
    <div className="process-board-layout">
      {/* Never measure a hidden React Flow viewport. Refit the canvas for each new proposal. */}
      {displayed ? (roomy || onlyCanvas) && <ProposalCanvas key={comparing ? "current" : chat.previewTurn} map={displayed} comparing={comparing} sources={initial.sources} /> : <>
      {view !== "text" && <div className="process-board-canvas" role="region" aria-label="Process whiteboard">
        {showingDraft && view === "canvas" && <ProcessCanvas jump={jump} onJumpDone={clearJump} key={canvasVersion}
          map={map} nodes={nodes} selectedConnectionIndex={selectedConnectionIndex} validConnection={validConnection}
          viewport={canvasViewport} onViewportChange={(value) => { if (map.steps.length) setCanvasViewport(value); }}
          onConnect={(value) => addConnection(value.source, value.target, "")}
          onMove={commitNodePositions}
          onSelectStep={(id) => { setSelection({ kind: "step", id }); setOverlay(null); }}
          onSelectConnection={openLinkDetails}
          onPaneClick={() => { setSelection(null); setOverlay(null); }} />}
        {!filesOpen && !overlay && !selectedConnection && map.steps.length > 1 &&
          <StepPicker map={map} activeId={activeId} jump={jumpToStep} />}
        {!map.steps.length && <div className="process-board-empty"><span className="process-board-empty-symbol" aria-hidden="true"><Workflow /></span>
          <strong>What starts this process?</strong>
          <p>Name the first event, then choose Add next step to connect an action, decision or outcome.</p>
          <div><button type="button" onClick={addStep}><Plus /> Add start box</button></div></div>}
        {!overlay && activeStep && <StepResources key={activeStep.id} label={activeStep.label} links={resources.get(activeStep.id) ?? []} />}
        {!overlay && linkDetails}
      </div>}
      {view !== "canvas" && <section className="process-board-text" aria-labelledby="process-board-text-heading">
        <h2 ref={textHeading} id="process-board-text-heading" tabIndex={-1}>Process steps</h2>
        {map.steps.length ? <ProcessMapSteps map={map} activeId={activeId} resources={resources} canAdd={canAddAdjacent} onAdd={addAdjacent} onSettings={openBoxSettings}
          onLink={openLinkDetails} selectedLink={selectedConnectionIndex} linkDetails={!overlay ? linkDetails : null} /> :
          <p className="muted">Use Add box to start the process.</p>}
        {map.steps.length > 1 && <form className="process-board-outline-link-form" onSubmit={(event) => {
          event.preventDefault();
          if (!addConnection(connection.from, connection.to, connection.label, setOutlineError)) return;
          setConnection({ from: "", to: "", label: "" }); setOutlineError("");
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
      </>}
    </div>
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
            <label>Owner or team<input value={settingsStep.owner} maxLength={100} placeholder="Name, job title or team"
              list="process-owner-roles"
              onChange={(event) => updateStep(settingsStep.id, { owner: event.target.value }, `step:${settingsStep.id}:owner`)}
              onBlur={endHistoryGroup} /></label></div>
          <datalist id="process-owner-roles">
            {["Run starter", "Reporting manager", "HR reviewer", "Department admin", "Function owner"].map(role =>
              <option value={role} key={role} />)}
          </datalist>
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
            {settingsStep.sourceIds.length > 0 && <div className="process-board-dialog-chips">{[...new Set(settingsStep.sourceIds)].map((id) => {
              const source = byId.get(id);
              const name = source?.name ?? "Unavailable source";
              return <span key={id}>
                {source?.href ? <Link href={source.href} prefetch={false}>{name}</Link> : name}
                <button type="button" aria-label={`Remove ${name}`} onClick={() => updateStep(settingsStep.id,
                  { sourceIds: settingsStep.sourceIds.filter((sourceId) => sourceId !== id) })}>×</button>
              </span>;
            })}</div>}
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
  </div>;
}
