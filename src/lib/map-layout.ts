import type { DepartmentMap } from "./department-map-schema";

type Point = { x: number; y: number };
export const mapColumn = 330;
export const mapRow = 228;

// Keep the order of paths out of each decision. Ignore only DFS back edges
// when ranking so a loop can't move its own starting box to a later column.
export function mapOrder(map: DepartmentMap) {
  const boxes = new Map(map.steps.map((step) => [step.id, step]));
  const outgoing = new Map(map.steps.map(({ id }) => [id, [] as number[]]));
  const destinations = new Set<string>();
  map.connections.forEach(({ from, to }, index) => {
    outgoing.get(from)?.push(index);
    destinations.add(to);
  });
  const discovered = new Set<string>();
  const visiting = new Set<string>();
  const returns = new Set<number>();
  const finished: string[] = [];
  function visit(id: string) {
    if (discovered.has(id) || !boxes.has(id)) return;
    discovered.add(id);
    visiting.add(id);
    for (const index of outgoing.get(id)!) {
      const { to } = map.connections[index];
      if (visiting.has(to)) returns.add(index);
      else visit(to);
    }
    visiting.delete(id);
    finished.push(id);
  }
  map.steps.filter(({ kind }) => kind === "start").forEach(({ id }) => visit(id));
  map.steps.filter(({ id }) => !destinations.has(id)).forEach(({ id }) => visit(id));
  map.steps.forEach(({ id }) => visit(id));

  const rank = new Map(map.steps.map(({ id }) => [id, 0]));
  for (const id of finished.reverse()) {
    for (const index of outgoing.get(id)!) {
      const { to } = map.connections[index];
      if (!returns.has(index)) rank.set(to, Math.max(rank.get(to)!, rank.get(id)! + 1));
    }
  }
  const columns: string[][] = [];
  for (const id of discovered) (columns[rank.get(id)!] ??= []).push(id);
  // Number both sides of a split before their shared destination.
  const visited = new Set(columns.flat());
  const numbers = new Map([...visited].map((id, index) => [id, index + 1]));
  return { boxes, outgoing, visited, numbers, columns, rank };
}

export function arrangeMap(map: DepartmentMap): DepartmentMap {
  const { columns, rank } = mapOrder(map);
  // Start a row only after a single forward handoff. Never split a
  // branching path, shortcut or return across two rows.
  const cuts = columns.flatMap((column, index) => {
    if (columns[index + 1]?.length !== 1) return [];
    const crossing = map.connections.filter(({ from, to }) => (rank.get(from)! <= index) !== (rank.get(to)! <= index));
    return crossing.length === 1 && column.includes(crossing[0].from) ? [index + 1] : [];
  });
  const positions = new Map<string, Point>();
  const width = Math.max(3, Math.ceil(Math.sqrt(map.steps.length * .8)));
  let top = 0;
  for (let first = 0; first < columns.length;) {
    const remaining = columns.length - first;
    let last = columns.length;
    if (remaining > Math.max(4, width)) {
      const target = first + Math.ceil(remaining / Math.ceil(remaining / width));
      const options = cuts.filter((cut) => cut >= first + 2 && cut <= columns.length - 2);
      last = options.sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0] ?? last;
    }
    const row = columns.slice(first, last);
    const height = Math.max(...row.map((column) => column.length));
    row.forEach((column, x) => column.forEach((id, y) => {
      positions.set(id, { x: x * mapColumn, y: top + (y + (height - column.length) / 2) * mapRow });
    }));
    top += height * mapRow + (height > 1 ? 80 : 0);
    first = last;
  }
  return { ...map, steps: map.steps.map((step) => ({ ...step, position: positions.get(step.id)! })) };
}

// Reserve room for the card, including a wrapped label and the add controls.
// Search both directions so even drafts near the canvas limits stay editable.
export function freePosition(preferred: Point, occupied: Point[]) {
  const clamp = (value: number) => Math.min(10000, Math.max(-10000, value));
  const x = clamp(preferred.x);
  const start = clamp(preferred.y);
  for (let distance = 0; distance <= 20000; distance += mapRow) {
    for (const y of [start + distance, start - distance]) {
      if (Math.abs(y) <= 10000 && occupied.every((p) => Math.abs(p.x - x) >= 270 || Math.abs(p.y - y) >= 210))
        return { x, y };
    }
  }
  throw new Error("No free position within the map bounds.");
}

// Saved positions are authoritative. Place additions relative to neighbours
// in the existing layout, including when an entire map has been dragged.
export function placeMissingSteps(map: DepartmentMap): DepartmentMap {
  if (map.steps.every((step) => step.position)) return map;
  const arranged = arrangeMap(map);
  const placed = new Map(map.steps.flatMap(({ id, position }) => position ? [[id, position] as const] : []));
  if (!placed.size) return arranged;
  const planned = new Map(arranged.steps.map(({ id, position }) => [id, position!]));
  for (const id of mapOrder(map).visited) {
    if (placed.has(id)) continue;
    const anchor = map.connections.find((edge) => edge.to === id && placed.has(edge.from))?.from ??
      map.connections.find((edge) => edge.from === id && placed.has(edge.to))?.to;
    const point = planned.get(id)!;
    const preferred = anchor ? {
      x: point.x + placed.get(anchor)!.x - planned.get(anchor)!.x,
      y: point.y + placed.get(anchor)!.y - planned.get(anchor)!.y,
    } : point;
    placed.set(id, freePosition(preferred, [...placed.values()]));
  }
  return { ...map, steps: map.steps.map((step) => step.position ? step : { ...step, position: placed.get(step.id)! }) };
}
