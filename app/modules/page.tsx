import Link from "next/link";
import { DepartmentSearchForm } from "@/components/department-search-form";
import { catalogSearch, departmentQuery, withDepartmentContext } from "@/lib/department-navigation";
import { Shell } from "@/components/shell";
import { listModules } from "@/lib/module-setup";
import { AddDomain } from "@/components/app-domains";
import { requireActor } from "@/lib/web-auth";

export default async function ModulesPage({ searchParams }: PageProps<"/modules">) {
  const actor = await requireActor();
  const departments = listModules(actor);
  const query = departmentQuery((await searchParams).q);
  const matches = catalogSearch(query);
  const modules = departments.filter((item) => matches(item.name, item.description));
  return <Shell actor={actor} section="modules">
    <header className="workspace-heading"><h1>Departments</h1>
      <div className="button-group">
        <Link className="button button-secondary" href="/process-landscape">Process landscape</Link>
        <Link className="button button-secondary" href="/processes">App register</Link>
        {actor.role === "function_owner" && <AddDomain />}
      </div></header>
    {departments.length > 0 && <div className="department-directory-search">
      <DepartmentSearchForm action="/modules" label="Search departments" placeholder="Search by name or description"
        query={query} clearHref="/modules" />
      {query && <p className="muted" role="status">{modules.length} {modules.length === 1 ? "department" : "departments"} found</p>}
    </div>}
    {modules.length ? <div className="object-tool-grid">{modules.map((module) =>
      <Link className="panel department-card" href={withDepartmentContext(module.href, { directoryQuery: query })} key={module.id}>
        <span className="department-card-icon" aria-hidden="true">{module.name.slice(0, 1).toUpperCase()}</span>
        <span className="department-card-copy"><strong>{module.name}</strong>
          {module.description && <span>{module.description}</span>}</span>
        <span className="department-card-arrow" aria-hidden="true">→</span>
      </Link>)}</div>
      : <section className="panel org-empty"><h2>{query ? "No matching departments" : "No departments yet"}</h2>
        <p>{query ? "Try another department name or description." : actor.role === "function_owner" ?
          "Add a department to group apps, tools, agents, and objects." : "Departments will appear here when they’re set up."}</p></section>}
  </Shell>;
}
