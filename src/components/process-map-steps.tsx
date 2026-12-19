import { mapOrder } from "@/lib/map-markdown";
import Link from "next/link";
import { Bot, ChevronRight, Database, FileText, Plus, Wrench } from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { DepartmentMap } from "@/lib/department-process-maps";
import { AdjacentBoxControl, type AddAdjacentBox } from "./process-map-adjacent-box";

export type StepResource = { id: string; name: string; kind: string; href?: string };

export function StepResources({ label, links }: { label: string; links: StepResource[] }) {
  if (!links.length) return null;
  return <nav className="map-step-resources" aria-label={`Resources for ${label}`}>
    {links.map(({ id, name, kind, href }) => {
      const Icon = kind === "Tool" ? Wrench : kind === "Object" ? Database : kind === "Agent" ? Bot : FileText;
      if (!href) return <span key={id} className="map-reference"><Icon aria-hidden="true" />{name}<small>Reference only</small></span>;
      return <Link key={id} href={href} prefetch={false} title={name}>
        <Icon aria-hidden="true" /><span><span className="sr-only">{kind === "Published app" ? "Request form" : kind} </span>{name}</span>
        <ChevronRight aria-hidden="true" />
      </Link>;
    })}
  </nav>;
}

export function ProcessMapSteps({ map, activeId, resources, canAdd, onAdd, onSettings, onLink, selectedLink, linkDetails }: {
  activeId?: string; resources: Map<string, StepResource[]>;
  map: DepartmentMap; canAdd: boolean; onAdd: AddAdjacentBox; onSettings: (id: string) => void;
  onLink: (index: number) => void; selectedLink: number; linkDetails: ReactNode;
}) {
  const { boxes, outgoing, visited } = mapOrder(map);
  const [inserting, setInserting] = useState<string>();
  const activeStep = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => {
    if (!document.querySelector("dialog:modal")) activeStep.current?.scrollIntoView({ block: "center" });
  }, [activeId]);
  return <ol className="process-text-steps">{[...visited].map((id) => {
    const step = boxes.get(id)!;
    const label = step.label || "Untitled box";
    const links = outgoing.get(id)!;
    return <li className="process-text-step" key={id} ref={activeId === id ? activeStep : null}
      aria-current={activeId === id ? "step" : undefined}>
      <div className="process-text-step-heading"><div>
        <p className="process-text-step-meta"><span>{step.kind}</span>{step.owner && <> · {step.owner}</>}</p>
        <h3>{label}</h3>
      </div>
      {map.steps.length > 1 && <button type="button" className="button button-secondary step-insert" disabled={!canAdd}
        aria-label={`Insert step next to ${label}`} aria-expanded={inserting === id} title="Insert step"
        onClick={() => setInserting(inserting === id ? undefined : id)}><Plus aria-hidden="true" /></button>}
      <button type="button" className="button button-secondary" data-text-box={id}
        aria-label={`Settings for ${label}`} onClick={() => onSettings(id)}>Settings</button></div>
      {step.detail && <p className="process-text-step-detail">{step.detail}</p>}
      <StepResources label={label} links={resources.get(id) ?? []} />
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
        {step.kind !== "end" && <AdjacentBoxControl text step={step} side="after"
          firstStep={map.steps.length === 1 && step.kind === "start"} disabled={!canAdd} onAdd={onAdd} />}
      </div>
    </li>;
  })}</ol>;
}
