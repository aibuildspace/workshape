import type { DepartmentMap } from "./department-process-maps";

export type MapReviewTarget =
  | { kind: "box"; id: string; field: "type" | "next" }
  | { kind: "link"; index: number; field: "condition" | "remove" }
  | { kind: "outline-link"; id: string; endpoint: "from" | "to" };

type MapReviewFinding = { message: string; summary?: string; targets: MapReviewTarget[] };

export function mapReviewFindings(map: DepartmentMap): MapReviewFinding[] {
  const issues: MapReviewFinding[] = [];
  const starts = map.steps.filter((step) => step.kind === "start");
  const ends = map.steps.filter((step) => step.kind === "end");
  if (starts.length !== 1) issues.push({ message: "Use exactly one Start box.",
    targets: starts.map(({ id }) => ({ kind: "box", id, field: "type" })) });
  if (!ends.length) issues.push({ message: "Add an End box so the process has a clear outcome.", targets: [] });

  const links = map.connections.map((edge, index) => ({ ...edge, index }));
  const outgoing = new Map(map.steps.map((step) => [step.id, links.filter((edge) => edge.from === step.id)]));
  const incoming = new Map(map.steps.map((step) => [step.id, links.filter((edge) => edge.to === step.id)]));
  for (const step of map.steps) {
    if (step.kind === "start" && incoming.get(step.id)!.length) issues.push({ message: `Remove links into Start: ${step.label}.`,
      summary: "Remove links into Start.",
      targets: incoming.get(step.id)!.map(({ index }) => ({ kind: "link", index, field: "remove" })) });
    if (step.kind === "end" && outgoing.get(step.id)!.length) issues.push({ message: `Remove links out of End: ${step.label}.`,
      summary: "Remove links out of End.",
      targets: outgoing.get(step.id)!.map(({ index }) => ({ kind: "link", index, field: "remove" })) });
    if (step.kind === "decision") {
      const paths = outgoing.get(step.id)!;
      if (paths.length < 2) {
        issues.push({ message: `Add at least two outgoing paths from decision: ${step.label}.`,
          summary: "Add at least two outgoing paths from this decision.",
          targets: [{ kind: "box", id: step.id, field: "next" }] });
      } else {
        const conditions = new Set<string>();
        const invalid: MapReviewTarget[] = [];
        for (const { label, index } of paths) {
          const condition = label.trim().toLowerCase();
          if (!condition || conditions.has(condition)) invalid.push({ kind: "link", index, field: "condition" });
          conditions.add(condition);
        }
        if (invalid.length) issues.push({ message: `Give each path from ${step.label} a different condition.`,
          summary: "Give each path from this decision a different condition.", targets: invalid });
      }
    }
  }

  if (starts.length === 1) {
    const visited = new Set<string>();
    const queue = [starts[0].id];
    while (queue.length) {
      const id = queue.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);
      queue.push(...outgoing.get(id)!.map((edge) => edge.to));
    }
    const unreachable = map.steps.filter((step) => !visited.has(step.id));
    if (unreachable.length) issues.push({ message: `Connect these boxes to Start: ${unreachable.map((step) => step.label).join(", ")}.`,
      summary: "Connect these boxes to Start.",
      targets: unreachable.map(({ id }) => ({ kind: "outline-link", id, endpoint: "to" })) });
  }
  if (ends.length) {
    const visited = new Set<string>();
    const queue = ends.map((step) => step.id);
    while (queue.length) {
      const id = queue.shift()!;
      if (visited.has(id)) continue;
      visited.add(id);
      queue.push(...incoming.get(id)!.map((edge) => edge.from));
    }
    const unfinished = map.steps.filter((step) => !visited.has(step.id));
    if (unfinished.length) issues.push({ message: `Connect these boxes to an End: ${unfinished.map((step) => step.label).join(", ")}.`,
      summary: "Connect these boxes to an End.",
      targets: unfinished.map(({ id }) => ({ kind: "outline-link", id, endpoint: "from" })) });
  }
  return issues;
}

export function mapReviewIssues(map: DepartmentMap): string[] {
  return mapReviewFindings(map).map((issue) => issue.message);
}
