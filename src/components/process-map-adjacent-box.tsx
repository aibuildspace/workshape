import { useId, useRef } from "react";
import type { DepartmentMap } from "@/lib/department-process-maps";

export type Side = "before" | "after";
export type AdjacentKind = "action" | "decision" | "end";
export type AddAdjacentBox = (id: string, side: Side, kind: AdjacentKind) => void;

export function AdjacentBoxControl({ step, side, disabled, onAdd, text = false, firstStep = false }: {
  step: Pick<DepartmentMap["steps"][number], "id" | "label">; side: Side; disabled: boolean; onAdd: AddAdjacentBox; text?: boolean; firstStep?: boolean;
}) {
  const id = useId();
  const menu = useRef<HTMLDivElement>(null);
  const options: AdjacentKind[] = side === "before" ? ["action", "decision"] : ["action", "decision", "end"];
  const title = firstStep ? "Add next step" : text ? `Add ${side}` : `Add a box ${side}`;
  const label = firstStep ? title : `${title} ${step.label || "untitled box"}`;
  const trigger = text ? "button button-secondary" :
    `process-board-arrow is-${side} nodrag nopan${firstStep ? " map-next-step" : ""}`;
  return <>
    <button type="button" className={trigger} popoverTarget={id}
      aria-label={label} title={firstStep ? title : `Add box ${side}`} disabled={disabled} onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        const popup = menu.current;
        if (!popup) return;
        if (popup.matches(":popover-open")) { popup.hidePopover(); return; }
        const bounds = event.currentTarget.getBoundingClientRect();
        popup.style.setProperty("--trigger-x", `${side === "before" ? bounds.left : bounds.right}px`);
        const spaceBelow = window.innerHeight - bounds.bottom;
        const showAbove = spaceBelow < 150 && bounds.top > spaceBelow;
        popup.style.top = showAbove ? "auto" : `${bounds.bottom + 5}px`;
        popup.style.bottom = showAbove ? `${window.innerHeight - bounds.top + 5}px` : "auto";
        popup.style.maxHeight = `${(showAbove ? bounds.top : spaceBelow) - 13}px`;
        popup.showPopover({ source: event.currentTarget });
        popup.querySelector("button")?.focus({ preventScroll: true });
      }}>
      {(text || firstStep) && title}
      {!text && <span aria-hidden="true">{side === "before" ? "←" : "→"}</span>}
    </button>
    <div ref={menu} id={id} popover="auto" className={`process-board-arrow-menu is-${side} nodrag nopan nowheel`}
      role="group" aria-label={label} onKeyDown={(event) => event.stopPropagation()}>
      {options.map((kind) => <button key={kind} type="button" onClick={(event) => {
        event.stopPropagation();
        menu.current?.hidePopover();
        onAdd(step.id, side, kind);
      }}>{kind === "end" ? "Outcome" : kind === "action" ? "Action" : "Decision"}</button>)}
    </div>
  </>;
}
