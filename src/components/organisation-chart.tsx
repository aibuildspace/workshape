"use client";

import { RecordRow } from "@/components/record-row";
import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

type Role = "employee" | "manager" | "hr" | "function_owner" | "directory_only";
type Person = { id: string; name: string; role: Role; managerId: string | null;
  jobTitle: string; department: string; revision: number };
const roleNames: Record<Role, string> = { employee: "Employee", manager: "Manager", hr: "HR reviewer",
  function_owner: "HR function owner", directory_only: "Directory only" };

export function OrganisationChart({ people, objectHref }: { people: Person[]; objectHref: string }) {
  const employeeHref = (id: string) => objectHref + (objectHref.includes("?") ? "&" : "?") + "person=" + id;
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [view, setView] = useState<"chart" | "list">("chart");
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const byId = useMemo(() => new Map(people.map((person) => [person.id, person])), [people]);
  const children = useMemo(() => {
    const map = new Map<string, Person[]>();
    for (const person of people) if (person.managerId) {
      map.set(person.managerId, [...(map.get(person.managerId) ?? []), person]);
    }
    return map;
  }, [people]);
  const departments = [...new Set(people.map((person) => person.department).filter(Boolean))].sort();
  const matches = people.filter((person) => (!department || person.department === department) &&
    [person.name, person.jobTitle, person.department].some((value) => value.toLocaleLowerCase().includes(query.toLocaleLowerCase())));
  const filtering = Boolean(query || department);
  const visible = new Set<string>();
  if (filtering) for (const person of matches) {
    const seen = new Set<string>();
    let current: Person | undefined = person;
    while (current && !seen.has(current.id)) {
      visible.add(current.id); seen.add(current.id);
      current = current.managerId ? byId.get(current.managerId) : undefined;
    }
  }
  const roots = people.filter((person) => !person.managerId || !byId.has(person.managerId));
  const shownRoots = (roots.length ? roots : people).filter((person) => !filtering || visible.has(person.id));

  function branch(person: Person, ancestors: Set<string>): ReactNode {
    if (ancestors.has(person.id)) return null;
    const nextAncestors = new Set(ancestors); nextAncestors.add(person.id);
    const reports = (children.get(person.id) ?? []).filter((child) => !filtering || visible.has(child.id));
    const expanded = filtering || !collapsed.has(person.id);
    return <li key={person.id}>
      <article className={`org-person-card${filtering && matches.some((match) => match.id === person.id) ? " is-match" : ""}`}>
        <span className="org-person-avatar" aria-hidden="true">{person.name.trim().slice(0, 1).toUpperCase()}</span>
        <div><h3><Link prefetch={false} href={employeeHref(person.id)}>{person.name}</Link></h3><p>{person.jobTitle || roleNames[person.role]}</p>
          <small>{person.department || "No team"}{person.role === "directory_only" ? " · Directory only" : ""} · {children.get(person.id)?.length ?? 0} {(children.get(person.id)?.length ?? 0) === 1 ? "direct report" : "direct reports"}</small></div>
        {reports.length > 0 && !filtering && <button type="button" aria-label={`${expanded ? "Collapse" : "Expand"} reports for ${person.name}`}
          aria-expanded={expanded} onClick={() => setCollapsed((current) => {
            const next = new Set(current);
            if (next.has(person.id)) next.delete(person.id); else next.add(person.id);
            return next;
          })}>{expanded ? "−" : "+"}</button>}
      </article>
      {reports.length > 0 && expanded && <ul>{reports.map((child) => branch(child, nextAncestors))}</ul>}
    </li>;
  }

  return <section className="org-tool" aria-label="Organisation chart tool">
    <div className="org-toolbar">
      <label>Search people<input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
        placeholder="Name, title, or team" /></label>
      <label>Team<select value={department} onChange={(event) => setDepartment(event.target.value)}>
        <option value="">All teams</option>{departments.map((value) => <option key={value}>{value}</option>)}
      </select></label>
      <div className="org-view-switch" role="group" aria-label="Chart view">
        <button type="button" aria-pressed={view === "chart"} onClick={() => setView("chart")}>Chart</button>
        <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>List</button>
      </div>
      {view === "chart" && !filtering && <div className="org-expand-actions">
        <button type="button" className="button button-secondary" onClick={() => setCollapsed(new Set())}>Expand all</button>
        <button type="button" className="button button-secondary" onClick={() => setCollapsed(new Set(people.map((person) => person.id)))}>Collapse all</button>
      </div>}
    </div>
    <p className="muted" role="status">{filtering ? `${matches.length} matching ${matches.length === 1 ? "person" : "people"}` : `${people.length} ${people.length === 1 ? "person" : "people"} in the employee list`}</p>
    {people.length === 0 ? <div className="panel org-empty"><h2>No people yet</h2><p>Add accounts to the Employee list to build the chart.</p></div> :
      matches.length === 0 ? <div className="panel org-empty"><h2>No matches</h2><p>Try another name, title, or team.</p></div> :
      view === "chart" ? <div className="org-chart-scroll" role="region" aria-label="Reporting hierarchy" tabIndex={0}>
        <ul className="org-tree">{shownRoots.map((person) => branch(person, new Set()))}</ul>
      </div> : <div className="case-table-scroll" role="region" aria-label="Reporting list" tabIndex={0}>
        <table className="case-table"><caption className="sr-only">People and reporting managers</caption>
          <thead><tr><th scope="col">Person</th><th scope="col">Position</th><th scope="col">Team</th><th scope="col">Reports to</th><th scope="col">Direct reports</th></tr></thead>
          <tbody>{matches.map((person) => <RecordRow key={person.id}><td><Link data-row-action className="text-link" prefetch={false} href={employeeHref(person.id)}>{person.name}</Link><small className="row-compact-meta">{roleNames[person.role]}</small></td>
            <td>{person.jobTitle || "—"}</td><td>{person.department || "—"}</td>
            <td>{person.managerId ? byId.get(person.managerId)?.name ?? "Unknown" : "—"}</td>
            <td>{children.get(person.id)?.length ?? 0}</td></RecordRow>)}</tbody>
        </table>
      </div>}
  </section>;
}
