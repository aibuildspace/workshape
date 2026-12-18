import { BaseEdge, MarkerType, type Edge, type EdgeProps, type Node, type Rect } from "@xyflow/react";
import type { DepartmentMap } from "@/lib/department-map-schema";

type Point = { x: number; y: number };
type Route = { points: Point[]; x: number; y: number; width: number };
type MapEdge = Edge<Route, "handoff">;

// Round only real corners. A straight link stays one continuous line.
function roundedPath(points: Point[]) {
  const first = points[0];
  let path = `M ${first.x} ${first.y}`;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], c = points[i + 1];
    if (!c || (a.x === c.x || a.y === c.y)) {
      path += ` L ${b.x} ${b.y}`;
      continue;
    }
    const radius = Math.min(10, Math.hypot(a.x - b.x, a.y - b.y) / 2, Math.hypot(c.x - b.x, c.y - b.y) / 2);
    const toward = (p: Point) => `${b.x + Math.sign(p.x - b.x) * radius} ${b.y + Math.sign(p.y - b.y) * radius}`;
    path += ` L ${toward(a)} Q ${b.x} ${b.y} ${toward(c)}`;
  }
  return path;
}

function Handoff({ data, label, markerEnd }: EdgeProps<MapEdge>) {
  if (!data) return null;
  const { points, x, y, width } = data;
  return <>
    <BaseEdge path={roundedPath(points)} markerEnd={markerEnd} interactionWidth={24} />
    {label && <foreignObject x={x - width / 2} y={y - 26} width={width} height={52} className="map-edge-caption">
      <div><span title={String(label)}><span>{label}</span></span></div>
    </foreignObject>}
  </>;
}

export const mapEdgeTypes = { handoff: Handoff };

function routeLink(from: Rect, to: Rect, boxes: Rect[], lane: number): Route {
  const left = from.x + from.width, right = to.x;
  const startY = from.y + from.height / 2, endY = to.y + to.height / 2;
  const x = (left + right) / 2;
  const y = (startY + endY) / 2 + lane * 56;
  const between = boxes.filter((box) => box.x > from.x && box.x < to.x);
  const blocked = between.some((box) => box.y < Math.max(startY, endY) + 12 &&
    box.y + box.height > Math.min(startY, endY) - 12);

  if (right - left >= 52 && !blocked) {
    const start = { x: left + 5, y: startY }, end = { x: right - 5, y: endY };
    const points = lane ? [start, { x: left + 22, y: startY }, { x: left + 22, y },
      { x: right - 24, y }, { x: right - 24, y: endY }, end] :
      [start, { x, y: startY }, { x, y: endY }, end];
    const inset = Math.abs(startY - endY) >= 80 ? 12 : 34;
    return { points, x, y, width: Math.min(140, right - left - inset) };
  }

  const startX = from.x + from.width / 2, endX = to.x + to.width / 2;
  const span = boxes.filter((box) => box.x < Math.max(startX, endX) && box.x + box.width > Math.min(startX, endX));
  const bottom = from.y + from.height;
  const targetBottom = to.y + to.height;

  // Vertical links can also point up, e.g. when a new suggestion is placed
  // below an existing box. Keep both arrowheads outside the boxes.
  if (Math.abs(startX - endX) < 48) {
    const down = startY < endY;
    const start = { x: startX, y: down ? bottom : from.y };
    const end = { x: endX, y: down ? to.y : targetBottom };
    const middle = (start.y + end.y) / 2;
    const obstructed = span.some((box) => box !== from && box !== to &&
      box.y < Math.max(start.y, end.y) && box.y + box.height > Math.min(start.y, end.y));
    if (!obstructed && !lane) return { points: [start, { x: startX, y: middle }, { x: endX, y: middle }, end],
      x: (startX + endX) / 2, y: middle, width: 180 };
    const side = Math.max(left, to.x + to.width) + 64 + lane * 56;
    return { points: [{ x: left, y: startY }, { x: side, y: startY }, { x: side, y: endY },
      { x: to.x + to.width, y: endY }], x: side, y: (startY + endY) / 2, width: 112 };
  }

  // Wrapped rows have one continuing link. Use the widest clear gap between
  // them, taking the outside corner if a sibling sits under the source.
  let lower = bottom, gap = 0, channel = 0;
  for (const box of span.sort((a, b) => a.y - b.y)) {
    if (box.y > to.y) break;
    if (box.y - lower > gap) {
      gap = box.y - lower;
      channel = (box.y + lower) / 2;
    }
    lower = Math.max(lower, box.y + box.height);
  }
  const wrap = gap >= 40;
  const above = startY <= endY;
  if (!wrap) {
    // Only route around boxes in this band. Other rows can share their x positions.
    const peers = span.filter((box) => box.y <= Math.max(startY, endY) && box.y + box.height >= Math.min(startY, endY));
    channel = above ? Math.min(...peers.map((box) => box.y)) - 44 : Math.max(...peers.map((box) => box.y + box.height)) + 44;
  }
  channel += lane * 56;
  const outside = wrap && span.some((box) => box.y >= bottom && box.y < channel && box.x <= startX && box.x + box.width >= startX);
  const corner = outside ? left + 28 : startX;
  const start = outside ? [{ x: left + 5, y: startY }, { x: corner, y: startY }] :
    [{ x: startX, y: wrap || !above ? bottom : from.y }];
  const end = { x: endX, y: wrap || above ? to.y : targetBottom };
  return { points: [...start, { x: corner, y: channel }, { x: endX, y: channel }, end],
    x: (corner + endX) / 2, y: channel, width: 180 };
}

// Both the read-only proposal and draft use live React Flow measurements,
// including while a box is being dragged or its label is being edited.
export function mapEdges(map: DepartmentMap, nodes: Node[], editor?: {
  selected: number; open: (index: number) => void;
}): MapEdge[] {
  const rects = new Map(nodes.map((node) => [node.id, { ...node.position,
    width: node.measured?.width ?? 210, height: node.measured?.height ?? 128 }]));
  const boxes = [...rects.values()];
  const labels = new Map(map.steps.map((step) => [step.id, step.label || "Untitled box"]));
  return map.connections.flatMap(({ from, to, label }, index): MapEdge[] => {
    const source = rects.get(from), target = rects.get(to);
    if (!source || !target) return [];
    const parallel = map.connections.filter((link) => link.from === from && link.to === to);
    const lane = parallel.indexOf(map.connections[index]) - (parallel.length - 1) / 2;
    const selected = editor?.selected === index;
    return [{
      id: String(index), type: "handoff", source: from, target: to, label, selected,
      data: routeLink(source, target, boxes, lane),
      markerEnd: { type: MarkerType.ArrowClosed, color: selected ? "#076e76" : "#7c8b9f",
        width: 36, height: 36, markerUnits: "userSpaceOnUse" },
      ariaLabel: `${labels.get(from)} → ${labels.get(to)}${label ? " · " + label : ""}`,
      focusable: !!editor, ariaRole: editor ? "button" : "img",
      domAttributes: editor ? {
        "aria-expanded": selected,
        onKeyDown(event) {
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            editor.open(index);
          }
        },
      } : undefined,
    }];
  });
}
