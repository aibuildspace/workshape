"use client";

import { useState, type ReactNode } from "react";

export function TraceFilters({ active, showError, shortcuts, children }: {
  active: number; showError: boolean; shortcuts: ReactNode; children: ReactNode;
}) {
  const [open, setOpen] = useState(showError);
  return <div className="trace-filters-shell">
    <div className="trace-filter-toolbar">
      {shortcuts}
      <button className="trace-control trace-filters-toggle" type="button" aria-expanded={open} aria-controls="trace-filter-fields"
        onClick={() => setOpen(!open)}>Filters{active > 0 && ` (${active})`}</button>
    </div>
    <div id="trace-filter-fields" hidden={!open}>{children}</div>
  </div>;
}
