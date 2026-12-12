"use client";

import { useState, type ReactNode } from "react";

export function TraceFilters({ active, showError, children }: { active: number; showError: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(showError);
  return <div className="trace-filters-shell">
    <button className="trace-control trace-filters-toggle" type="button" aria-expanded={open} aria-controls="trace-filter-fields"
      onClick={() => setOpen(!open)}>Filters{active > 0 && ` (${active})`}</button>
    <div id="trace-filter-fields" data-open={open}>{children}</div>
  </div>;
}
