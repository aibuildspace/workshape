"use client";

import Form from "next/form";
import { useState } from "react";
import type { WorkFilters } from "@/lib/work-queue";

type Options = [value: string, label: string][];

export function WorkQueueFilters({ filters, kinds, departments, dueDates, statuses }: {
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
    <div className="work-search-row">
      <label className="sr-only" htmlFor="work-search">{assigned ? "Search work" : "Search cases"}</label>
      <input id="work-search" type="search" name="q" defaultValue={filters.query}
        placeholder={assigned ? "Find work" : "Find cases"} maxLength={100} />
      <button className="button button-secondary" type="submit">Search</button>
    </div>
    <details className="work-filter-details">
      <summary>Filters</summary>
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
