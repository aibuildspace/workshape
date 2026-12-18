"use client";

import { ArrowUpRight, ChevronDown, ChevronRight, Workflow } from "lucide-react";
import { useId, useState } from "react";
import type { requestFormMaps } from "@/lib/department-process-maps";

type LinkedMap = ReturnType<typeof requestFormMaps>[number];

function MapReference({ map }: { map: LinkedMap }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const single = map.steps.length === 1 ? map.steps[0] : null;
  const stepHref = (id: string) => `${map.href}?step=${encodeURIComponent(id)}`;
  return <div className="intake-map">
    <div className="intake-map-row">
      <a href={single ? stepHref(single.id) : map.href} target="_blank" rel="noopener noreferrer">
        <Workflow aria-hidden="true" /><span><span className="sr-only">Process map </span>{map.name}</span>
        {single && <><ChevronRight aria-hidden="true" /><strong>Step {single.number} · {single.label}</strong></>}
        <ArrowUpRight aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
      </a>
      {map.draft && <small>Draft</small>}
      {!single && <button type="button" aria-expanded={expanded} aria-controls={listId}
        onClick={() => setExpanded(!expanded)}>
        {map.steps.length} linked steps <ChevronDown aria-hidden="true" />
      </button>}
    </div>
    {!single && <ol id={listId} hidden={!expanded} aria-label={`Linked steps in ${map.name}`}>
      {map.steps.map((step) => <li key={step.id}>
        <a href={stepHref(step.id)} target="_blank" rel="noopener noreferrer">
          <span><span className="sr-only">Step </span>{step.number}</span>
          {step.label}<ArrowUpRight aria-hidden="true" /><span className="sr-only"> (opens in a new tab)</span>
        </a>
      </li>)}
    </ol>}
  </div>;
}

export function RequestMapLinks({ maps }: { maps: LinkedMap[] }) {
  if (!maps.length) return null;
  const links = maps.map((map) => <MapReference key={map.id} map={map} />);
  return <nav aria-label="Linked process maps" className="intake-maps">
    {maps.length === 1 ? links : <details>
      <summary><Workflow aria-hidden="true" />{maps.length} linked process maps<ChevronDown aria-hidden="true" /></summary>
      {links}
    </details>}
  </nav>;
}
