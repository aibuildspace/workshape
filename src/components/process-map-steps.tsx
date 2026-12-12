import type { ReactNode } from "react";
import type { DepartmentMap } from "@/lib/department-process-maps";
import { AdjacentBoxControl, type AddAdjacentBox } from "./process-map-adjacent-box";

export function ProcessMapSteps({ map, canAdd, onAdd, onSettings, onLink, selectedLink, linkDetails }: {
  map: DepartmentMap; canAdd: boolean; onAdd: AddAdjacentBox; onSettings: (id: string) => void;
  onLink: (index: number) => void; selectedLink: number; linkDetails: ReactNode;
}) {
  const boxes = new Map(map.steps.map((step) => [step.id, step]));
  const outgoing = new Map(map.steps.map(({ id }) => [id, [] as number[]]));
  map.connections.forEach((link, index) => outgoing.get(link.from)?.push(index));
  const destinations = new Set(map.connections.map(({ to }) => to));
  const visited = new Set<string>();
  function visit(id: string) {
    if (visited.has(id) || !boxes.has(id)) return;
    visited.add(id);
    for (const index of outgoing.get(id)!) visit(map.connections[index].to);
  }
  map.steps.filter(({ kind }) => kind === "start").forEach(({ id }) => visit(id));
  map.steps.filter(({ id }) => !destinations.has(id)).forEach(({ id }) => visit(id));
  map.steps.forEach(({ id }) => visit(id));

  return <ol className="process-text-steps">{[...visited].map((id) => {
    const step = boxes.get(id)!;
    const label = step.label || "Untitled box";
    const links = outgoing.get(id)!;
    return <li className="process-text-step" key={id}>
      <div className="process-text-step-heading"><div>
        <p className="process-text-step-meta"><span>{step.kind}</span>{step.owner && <> · {step.owner}</>}</p>
        <h3>{label}</h3>
      </div><button type="button" className="button button-secondary" data-text-box={id}
        aria-label={`Settings for ${label}`} onClick={() => onSettings(id)}>Settings</button></div>
      {step.detail && <p className="process-text-step-detail">{step.detail}</p>}
      {links.length > 0 && <ul className="process-text-step-links" aria-label={`Links from ${label}`}>
        {links.map((index) => {
          const link = map.connections[index];
          const destination = boxes.get(link.to)?.label || "Untitled box";
          return <li key={index}>
            <button type="button" className="process-board-review-action" data-text-link={index}
              onClick={() => onLink(index)}><span aria-hidden="true">→ </span>{destination}{link.label && ` · ${link.label}`}</button>
            {selectedLink === index && linkDetails}
          </li>;
        })}
      </ul>}
      <div className="button-group process-text-step-actions">
        {step.kind !== "start" && <AdjacentBoxControl text step={step} side="before" disabled={!canAdd} onAdd={onAdd} />}
        {step.kind !== "end" && <AdjacentBoxControl text step={step} side="after" disabled={!canAdd} onAdd={onAdd} />}
      </div>
    </li>;
  })}</ol>;
}
