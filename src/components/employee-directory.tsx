"use client";

import Link from "next/link";
import { displayAccountEmail } from "@/lib/account-display";
import { withDepartmentContext, type DepartmentSearch } from "@/lib/department-navigation";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { changeDirectoryArchive, saveDirectoryPerson, saveEmployeeRecord } from "../../app/actions";

type Role = "employee" | "manager" | "hr" | "function_owner" | "directory_only";
type Person = { id: string; name: string; role: Role; managerId: string | null;
  jobTitle: string; department: string; revision: number; email?: string;
  kind: "account" | "directory"; isManager: boolean; archived: boolean };
type Change = { id: number; previousManagerId: string | null; managerId: string | null;
  previousJobTitle: string; jobTitle: string; previousDepartment: string; department: string;
  changedAt: string; changedBy: string; kind: string; previousName: string | null; name: string | null };
const roleNames: Record<Role, string> = { employee: "Employee", manager: "Manager", hr: "HR reviewer",
  function_owner: "HR function owner", directory_only: "Directory only" };

export function EmployeeDirectory({ people, canManage, selectedId, history, moduleId, departmentContext }: {
  people: Person[]; canManage: boolean; selectedId: string | null; history: Change[]; moduleId?: string; departmentContext?: DepartmentSearch;
}) {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [department, setDepartment] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [pending, startTransition] = useTransition();
  const selected = people.find((person) => person.id === selectedId);
  const selectedEmail = displayAccountEmail(selected?.email);
  const [showArchived, setShowArchived] = useState(selected?.archived ?? false);
  const [name, setName] = useState(selected?.name ?? "");
  const [jobTitle, setJobTitle] = useState(selected?.jobTitle ?? "");
  const [editDepartment, setEditDepartment] = useState(selected?.department ?? "");
  const [managerId, setManagerId] = useState(selected?.managerId ?? "");
  const [isManager, setIsManager] = useState(selected?.isManager ?? false);
  const [revision, setRevision] = useState(selected?.revision ?? 1);
  const names = new Map(people.map((person) => [person.id, person.name]));
  const departments = [...new Set(people.map((person) => person.department).filter(Boolean))].sort();
  const filtered = useMemo(() => people.filter((person) => {
    const matchesQuery = [person.name, person.jobTitle, person.department, displayAccountEmail(person.email) ?? ""]
      .some((value) => value.toLocaleLowerCase().includes(query.toLocaleLowerCase()));
    return matchesQuery && (!department || person.department === department) && (showArchived || !person.archived);
  }), [people, query, department, showArchived]);
  const descendants = new Set<string>();
  if (selected) {
    const visit = (id: string) => people.filter((person) => person.managerId === id).forEach((person) => {
      if (!descendants.has(person.id)) { descendants.add(person.id); visit(person.id); }
    });
    visit(selected.id);
  }
  const managerOptions = people.filter((person) => person.isManager && !person.archived &&
    (selected?.kind === "directory" || person.kind === "account") && person.id !== selected?.id && !descendants.has(person.id));

  function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    setError(""); setSuccess("");
    startTransition(async () => {
      const result = selected.kind === "directory"
        ? await saveDirectoryPerson({ personId: selected.id, expectedRevision: revision, name,
          jobTitle, department: editDepartment, managerId: managerId || null, isManager })
        : await saveEmployeeRecord({ personId: selected.id, expectedRevision: revision,
          jobTitle, department: editDepartment, managerId: managerId || null });
      if (result.error) { setError(result.error); return; }
      setRevision(result.saved!.revision);
      setSuccess(result.saved!.changed ? "Employee record updated." : "No changes to save.");
      router.refresh();
    });
  }

  function archivePerson(archive: boolean) {
    if (!selected || selected.kind !== "directory") return;
    setError(""); setSuccess("");
    startTransition(async () => {
      const result = await changeDirectoryArchive({ personId: selected.id, expectedRevision: revision, archive });
      if (result.error) { setError(result.error); return; }
      setRevision(result.saved!.revision);
      setShowArchived(archive);
      setSuccess(archive ? "Directory record archived. It is hidden from the chart." : "Directory record restored.");
      router.refresh();
    });
  }

  return <div className="employee-object-layout">
    <section className="panel employee-list-panel" aria-labelledby="employee-list-heading">
      <div className="section-heading"><div><h2 id="employee-list-heading">People</h2><p>{people.filter((person) => !person.archived).length} active records</p></div></div>
      <div className="employee-filters">
        <label>Search people<input type="search" value={query} onChange={(event) => setQuery(event.target.value)}
          placeholder="Name, title, or team" /></label>
        <label>Team<select value={department} onChange={(event) => setDepartment(event.target.value)}>
          <option value="">All teams</option>{departments.map((value) => <option key={value}>{value}</option>)}
        </select></label>
        {canManage && <label className="employee-archived-filter"><input type="checkbox" checked={showArchived}
          onChange={(event) => setShowArchived(event.target.checked)} /> Show archived</label>}
      </div>
      {filtered.length ? <div className="case-table-scroll" role="region" aria-label="Employee list" tabIndex={0}>
        <table className="case-table"><caption className="sr-only">Employee list and reporting lines</caption>
          <thead><tr><th scope="col">Person</th><th scope="col">Position</th><th scope="col">Team</th><th scope="col">Reports to</th></tr></thead>
          <tbody>{filtered.map((person) => <tr key={person.id} className={person.id === selectedId ? "is-selected" : ""}>
            <td><Link className="text-link" href={withDepartmentContext(
              `/objects/employees?person=${person.id}${moduleId ? `&module=${moduleId}` : ""}`, departmentContext ?? {})}>
              {person.name}</Link><small className="row-compact-meta">{person.archived ? "Archived · " : ""}{roleNames[person.role]}</small></td>
            <td>{person.jobTitle || "—"}</td><td>{person.department || "—"}</td>
            <td>{person.managerId ? names.get(person.managerId) ?? "Unknown" : "—"}</td>
          </tr>)}</tbody>
        </table></div> : <p className="muted">No people match those filters.</p>}
    </section>
    <section className="panel employee-detail-panel" aria-labelledby="employee-detail-heading">
      {selected ? <><h2 id="employee-detail-heading">{selected.name}</h2>
        <p className="muted">{selected.archived ? "Archived · " : ""}{roleNames[selected.role]}{selectedEmail ? ` · ${selectedEmail}` : ""}</p>
        {canManage && !selected.archived ? <form onSubmit={save} className="employee-edit-form">
          {selected.kind === "directory" && <label>Name<input type="text" required maxLength={100} value={name}
            onChange={(event) => setName(event.target.value)} /></label>}
          <label>Job title<input type="text" maxLength={100} value={jobTitle} onChange={(event) => setJobTitle(event.target.value)}
            placeholder="e.g. People operations lead" /></label>
          <label>Team<input type="text" maxLength={100} value={editDepartment}
            onChange={(event) => setEditDepartment(event.target.value)} placeholder="e.g. People operations" /></label>
          <label>Reports to<select value={managerId} disabled={selected.role === "function_owner"}
            onChange={(event) => setManagerId(event.target.value)}>
            <option value="">{selected.role === "employee" ? "Choose a manager" : "No reporting manager"}</option>
            {managerOptions.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select></label>
          {selected.kind === "directory" && <label className="employee-manager-check"><input type="checkbox"
            checked={isManager} onChange={(event) => setIsManager(event.target.checked)} /> Can manage directory people</label>}
          <p className="muted">{selected.kind === "account" ?
            "A new reporting manager receives future manager-review requests. Existing cases keep their recorded reviewer. Team is a directory label and does not grant Workshape department access." :
            "Directory-only people appear in the chart but cannot sign in, submit requests, or approve cases. Team is a directory label and does not grant Workshape department access."}</p>
          {error && <p className="form-error" role="alert">{error}</p>}
          {success && <p className="notice" role="status">{success}</p>}
          <button className="button button-primary" disabled={pending} type="submit">{pending ? "Saving…" : "Save employee record"}</button>
        </form> : <dl className="employee-facts">
          <div><dt>Job title</dt><dd>{selected.jobTitle || "Not set"}</dd></div>
          <div><dt>Team</dt><dd>{selected.department || "Not set"}</dd></div>
          <div><dt>Reports to</dt><dd>{selected.managerId ? names.get(selected.managerId) ?? "Unknown" : "No reporting manager"}</dd></div>
        </dl>}
        {canManage && selected.kind === "directory" && <div className="employee-archive-action">
          <p className="muted">{selected.archived ? "Restore this person to the employee list and chart." :
            "Archiving hides this person from the chart. Reassign direct reports first."}</p>
          <button className="button button-secondary" type="button" disabled={pending}
            onClick={() => archivePerson(!selected.archived)}>{selected.archived ? "Restore person" : "Archive person"}</button>
          {selected.archived && error && <p className="form-error" role="alert">{error}</p>}
          {selected.archived && success && <p className="notice" role="status">{success}</p>}
        </div>}
        {canManage && history.length > 0 && <details className="employee-history"><summary>Recent changes ({history.length})</summary>
          <ol>{history.map((event) => <li key={event.id}>
            <strong>{event.changedBy}</strong> · {event.kind} · <time dateTime={event.changedAt}>{new Date(event.changedAt).toLocaleString()}</time>
            {event.previousName && event.name && event.previousName !== event.name && <span>Name: {event.previousName} → {event.name}</span>}
            <span>Manager: {event.previousManagerId ? names.get(event.previousManagerId) ?? "Unknown" : "None"} → {event.managerId ? names.get(event.managerId) ?? "Unknown" : "None"}</span>
            <span>Title: {event.previousJobTitle || "None"} → {event.jobTitle || "None"}</span>
            <span>Team: {event.previousDepartment || "None"} → {event.department || "None"}</span>
          </li>)}</ol></details>}
      </> : <><h2 id="employee-detail-heading">No people yet</h2><p>Add an account to start the employee list.</p></>}
    </section>
  </div>;
}
