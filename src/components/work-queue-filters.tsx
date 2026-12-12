"use client";

import Link from "next/link";
import { useState } from "react";
import type { WorkFilters } from "@/lib/work-queue";

type Options = [value: string, label: string][];

export function WorkQueueFilters({ filters, kinds, departments, dueDates, statuses, filtered }: {
  filters: WorkFilters;
  kinds: Options;
  departments: Options;
  dueDates: Options;
  statuses: Options;
  filtered: boolean;
}) {
  const [kind, setKind] = useState<WorkFilters["kind"]>(filters.kind);
  const assigned = filters.view === "assigned";
  const showCaseStatus = kind === "all" || kind === "case";

  return <form action="/work" className="case-table-filters">
    {!assigned && <input type="hidden" name="view" value={filters.view} />}
    <div className="work-filter-field">
      <label htmlFor="work-search">{assigned ? "Search work" : "Search cases"}</label>
      <input id="work-search" type="search" name="q" defaultValue={filters.query}
        placeholder="Title, person, or case ID" maxLength={100} />
    </div>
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
    <button className="button button-secondary" type="submit">Apply filters</button>
    {filtered && <Link className="text-link" href={assigned ? "/work" : `/work?view=${filters.view}`}>Clear</Link>}
  </form>;
}
