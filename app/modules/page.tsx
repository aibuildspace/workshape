import Link from "next/link";
import { ChevronRight, Network } from "lucide-react";
import { CatalogSearch } from "@/components/catalog-search";
import { catalogSearch, departmentDirectoryHref, departmentDirectoryScope, departmentQuery, withDepartmentContext } from "@/lib/department-navigation";
import { Shell } from "@/components/shell";
import { listModules } from "@/lib/module-setup";
import { AddDomain } from "@/components/app-domains";
import { requireActor } from "@/lib/web-auth";
import { canReadDomain } from "@/lib/workflow";

export default async function ModulesPage({ searchParams }: PageProps<"/modules">) {
  const actor = await requireActor();
  const departments = listModules(actor);
  const params = await searchParams;
  const isOwner = actor.role === "function_owner";
  const scope = isOwner ? undefined : departmentDirectoryScope(params.scope);
  const query = departmentQuery(params.q);
  const matches = catalogSearch(query);
  const modules = departments.filter((item) => matches(item.name, item.description) && (!scope || canReadDomain(actor, item.id)));
  return <Shell actor={actor} section="modules">
    <div className="department-directory">
      <header className="workspace-heading catalog-heading"><div><h1>Departments</h1>
        <p className="muted">Find a team’s forms, processes, tools and agents.</p></div>
        <div className="button-group">
          <Link className="button button-secondary" href="/process-landscape"><Network size={15} /> Process landscape</Link>
          {isOwner && <AddDomain />}
        </div></header>
      {departments.length > 0 && <div className="department-directory-controls">
        {!isOwner && <nav className="workspace-view-nav" aria-label="Department directory">
          <Link href={departmentDirectoryHref(query)} aria-current={!scope ? "page" : undefined}>All departments</Link>
          <Link href={departmentDirectoryHref(query, "member")} aria-current={scope ? "page" : undefined}>My departments</Link>
        </nav>}
        <CatalogSearch action="/modules" label="Search departments" placeholder="Search by name or description"
          query={query} clearHref={departmentDirectoryHref("", scope)} filters={{ scope }} />
        <p className="muted catalog-result-count" role="status">{modules.length} {modules.length === 1 ? "department" : "departments"}</p>
      </div>}
      {modules.length ? <div className="department-directory-grid">{modules.map((module) =>
        <Link className="panel department-card" href={withDepartmentContext(module.href, { directoryQuery: query, directoryScope: scope })} key={module.id}>
          <span className="department-card-icon" aria-hidden="true">{module.name.slice(0, 1).toUpperCase()}</span>
          <span className="department-card-copy"><strong>{module.name}</strong>
            {module.description && <span>{module.description}</span>}</span>
          <ChevronRight size={16} className="department-card-arrow" aria-hidden="true" />
        </Link>)}</div>
        : <section className="panel org-empty"><h2>{query ? "No matching departments" : scope ? "No department memberships" : "No departments yet"}</h2>
          <p>{query ? "Try another department name or description." : scope ? "Browse all departments to find published forms and shared tools." : isOwner ?
            "Add a department to group request forms, tools, and agents." : "Departments will appear here when they’re set up."}</p>
          {scope && <Link className="text-link" href={departmentDirectoryHref(query)}>View all departments</Link>}</section>}
    </div>
  </Shell>;
}
