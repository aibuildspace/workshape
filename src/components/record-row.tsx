"use client";

import type { ComponentPropsWithoutRef, MouseEvent } from "react";

// Keep one real link or disclosure button in the tab order. Delegate only blank space
// and plain cell content, so other controls and drag-to-copy keep their usual behavior.
function activateRow(event: MouseEvent<HTMLTableRowElement>) {
  if (event.defaultPrevented || event.altKey || !(event.target instanceof Element) ||
      event.target.closest("a,button,input,label,select,textarea,summary,[contenteditable],[role=button]")) return;
  const row = event.currentTarget;
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && selection.containsNode(row, true)) return;
  const action = row.querySelector<HTMLElement>("a[data-row-action],button[data-row-action]:enabled");
  if (!action || action.closest("tr") !== row) return;
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button === 1) {
    if (action instanceof HTMLAnchorElement) window.open(action.href, "_blank", "noopener");
  } else if (event.button === 0) {
    action.click();
  }
}

export function RecordRow(props: ComponentPropsWithoutRef<"tr">) {
  return <tr {...props} data-record-row="" onClick={activateRow} onAuxClick={activateRow} />;
}
