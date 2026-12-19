"use client";

import { useState } from "react";
import Link from "next/link";
import { roleLabel } from "@/lib/account-display";
import { departmentSettingsHref } from "@/lib/department-navigation";
import type { resourcePermissions } from "@/lib/resource-permissions";

type Review = ReturnType<typeof resourcePermissions>;

export function ResourceAccess({ departments, review }: { departments: { id: string; name: string }[]; review: Review | null }) {
  if (!review) return <section className="panel content-panel">
    <h2>No departments to review</h2>
    <p className="muted">Create a department to review access to its resources.</p>
    <Link className="text-link" href="/modules">Open departments <span aria-hidden="true">→</span></Link>
  </section>;

  return <AccessSelection key={`${review.department.id}:${review.subject.id}`} departments={departments} review={review} />;
}

function AccessSelection({ departments, review }: { departments: { id: string; name: string }[]; review: Review }) {
  const [department, setDepartment] = useState(review.department.id);
  const [person, setPerson] = useState(review.subject.id);
  const switching = department !== review.department.id;
  const pending = switching || person !== review.subject.id;
  return <>
    <div className="panel content-panel resource-access-controls">
      {departments.length > 1 ? <form action="/admin/permissions">
        <input type="hidden" name="view" value="resources" />
        <label>Department<select name="department" value={department} onChange={event => setDepartment(event.target.value)}>
          {departments.map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
        </select></label>
        <button type="submit" className="button button-secondary">Open department</button>
      </form> : <p><strong>Department</strong> {review.department.name}</p>}
      {!switching && <form action="/admin/permissions">
        <input type="hidden" name="view" value="resources" />
        <input type="hidden" name="department" value={review.department.id} />
        <label>Person<select name="person" value={person} onChange={event => setPerson(event.target.value)}>
          {review.people.map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
        </select></label>
        <button type="submit" className="button button-primary">Review access</button>
      </form>}
    </div>

    {pending ? <p className="notice" role="status">{switching
      ? "Open the selected department to choose a person."
      : "Choose Review access to see permissions for the selected person."}</p> :
    <section className="panel content-panel resource-access-review" aria-labelledby="effective-resource-access">
      <div className="resource-access-heading">
        <div><h2 id="effective-resource-access">Access for {review.subject.name}</h2>
          <p className="muted">{roleLabel[review.subject.role]} · {review.subject.membership === "Function owner" ?
            "Implicit department admin access" : review.subject.membership}</p>
        </div>
        <Link className="text-link" href={departmentSettingsHref(review.department.id, "members", {}, { person: review.subject.id })}>Manage members <span aria-hidden="true">→</span></Link>
      </div>
      <p className="muted">Review the current rules. Resource placement and links do not grant record access.</p>
      <div className="resource-access-list">
        {review.resources.map((resource) => {
          const results = resource.checks.map((check) => check.result);
          const summary = (["Allowed", "Denied", "Conditional"] as const).flatMap((result) => {
            const count = results.filter((current) => current === result).length;
            return count ? `${count} ${result.toLowerCase()}` : [];
          }).join(" · ");
          // Native disclosure controls can change their open attribute before hydration.
          return <details key={resource.id} open={resource.id === "department-settings" ? true : undefined} suppressHydrationWarning>
            <summary>
              <span><strong>{resource.name}</strong><small>{resource.kind}</small></span>
              <span className="resource-access-count">{summary}</span>
            </summary>
            <dl className="resource-access-rules">{resource.checks.map((check) => <div key={check.action}>
              <dt>{check.action}</dt>
              <dd><span className="resource-access-result" data-result={check.result}>{check.result}</span>
                <span>{check.reason}</span></dd>
            </div>)}</dl>
            {resource.href && <Link className="resource-access-link text-link" href={resource.href}>
              Open {resource.name} <span aria-hidden="true">→</span>
            </Link>}
          </details>;
        })}
      </div>
    </section>}
  </>;
}
