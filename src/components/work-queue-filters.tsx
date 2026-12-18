"use client";

import Form from "next/form";
import { SlidersHorizontal } from "lucide-react";
import { SearchBox } from "./catalog-search";
import { useState } from "react";
import type { WorkFilters } from "@/lib/work-queue";

type Options = [value: string, label: string][];

export function WorkQueueFilters({ clearSearchHref, filters, kinds, departments, dueDates, statuses }: {
  clearSearchHref: string;
  filters: WorkFilters;
  kinds: Options;
  departments: Options;
  dueDates: Options;
  statuses: Options;
}) {
  const [kind, setKind] = useState<WorkFilters["kind"]>(filters.kind);
  const assigned = filters.view === "assigned";
  const showCaseStatus = kind === "all" || kind === "case";

  return <Form action="/work" scroll={false} className="work-search-form" role="search"
    aria-label={assigned ? "Search assigned work" : "Search cases"}>
    {!assigned && <input type="hidden" name="view" value={filters.view} />}
    <SearchBox label={assigned ? "Search work" : "Search cases"} query={filters.query}
      placeholder={assigned ? "Search assigned work" : "Search cases"} clearHref={clearSearchHref} />
    <details className="work-filter-details">
      <summary><SlidersHorizontal size={15} /> Filters</summary>
      <div className="work-filter-fields">
        {assigned && <>
          <div className="work-filter-field">
            <label htmlFor="work-kind">Work type</label>
            <select id="work-kind" name="kind" value={kind} onChange={(event) => setKind(event.target.value as WorkFilters["kind"])}>
              <option value="all">All types</option>
              {kinds.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="work-filter-field">
            <label htmlFor="work-department">Department</label>
            <select id="work-department" name="department" defaultValue={filters.department}>
              <option value="">All departments</option>
              {departments.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="work-filter-field">
            <label htmlFor="work-due">Due date</label>
            <select id="work-due" name="due" defaultValue={filters.due}>
              <option value="all">Any due date</option>
              {dueDates.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </>}
        <div className="work-filter-field" hidden={!showCaseStatus}>
          <label htmlFor="work-case-status">Case status</label>
          <select id="work-case-status" name="status" defaultValue={filters.status} disabled={!showCaseStatus}>
            <option value="all">All statuses</option>
            {statuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <button className="button button-primary" type="submit">Apply filters</button>
      </div>
    </details>
  </Form>;
}
