import Link from "next/link";
import { DepartmentSearchForm } from "@/components/department-search-form";
import { LibraryNav } from "@/components/library-nav";
import { Shell } from "@/components/shell";
import { catalogSearch, departmentQuery } from "@/lib/department-navigation";
import { financeToolCatalog } from "@/lib/finance";
import { lifecycleDepartments } from "@/lib/hr-lifecycle";
import { modulePlacements } from "@/lib/module-setup";
import { listTools } from "@/lib/organisation";
import { canUsePayrollPayments, payrollDepartments } from "@/lib/payroll";
import { teamToolCatalog } from "@/lib/team-tools";
import { toolDirectoryHref, withToolContext } from "@/lib/tool-navigation";
import { requireActor } from "@/lib/web-auth";
import { recruitmentDepartments } from "@/lib/recruitment";
import { libraryToolManifest, lifecycleToolManifest, recruitmentToolManifest } from "@/lib/tool-manifests";

type Department = { id: string; name: string };
type Tool = { id: string; name: string; description: string; href: string; department?: Department;
  searchTerms?: string[]; linkedObject?: { name: string; href: string } };

export default async function ToolsPage({ searchParams }: PageProps<"/tools">) {
  const actor = await requireActor();
  const query = departmentQuery((await searchParams).q);
  const modules = modulePlacements(actor);
  const catalog: Tool[] = [
    ...recruitmentDepartments(actor).map((department) => ({ id: "recruitment", department, name: recruitmentToolManifest.name,
      description: recruitmentToolManifest.description, href: `/recruitment/${department.id}`,
      searchTerms: ["candidates", "hiring", "careers", "applications"] })),
    ...listTools(actor).map((tool) => ({
      ...tool, searchTerms: [tool.objectName, ...modules.filter((module) => module.toolIds.includes(tool.id)).map(({ name }) => name)],
      linkedObject: { name: tool.objectName, href: "/objects/employees" },
    })),
    ...lifecycleDepartments(actor).map((department) => ({
      id: "employee-lifecycle", department, name: lifecycleToolManifest.name,
      description: lifecycleToolManifest.description,
      href: `/hr/${department.id}`,
    })),
    ...payrollDepartments(actor).map((department) => ({ id: "payroll-handoff", department, name: libraryToolManifest("payroll-handoff").name,
      description: libraryToolManifest("payroll-handoff").description, href: `/payroll/${department.id}` })),
    ...financeToolCatalog(actor).map(({ id, name, description, domain: department, view, objectName }) => ({
      id, name, description, department, searchTerms: [objectName],
      href: `/finance/${department.id}?view=${view}`,
    })),
    ...modules.filter(({ id }) => canUsePayrollPayments(actor, id)).map((department) => ({
      id: "payroll-payments", department, name: "Payroll payments",
      description: "Review payroll batches and record completed payments.", href: `/finance/${department.id}/payroll`,
    })),
    ...teamToolCatalog(actor).map(({ id, name, description, domainId, domainName, objectName }) => ({
      id, name, description, department: { id: domainId, name: domainName }, searchTerms: [objectName],
      href: `/team/${domainId}?view=${id === "action-tracker" ? "actions" : id === "document-registry" ? "registry" : "documents"}`,
    })),
  ];
  const matches = catalogSearch(query);
  const tools = catalog.filter((tool) => matches(tool.name, tool.description, tool.department?.name ?? "Shared tools", ...(tool.searchTerms ?? [])))
    .sort((first, second) => first.name.localeCompare(second.name));
  const locations = new Map(tools.map((tool) => tool.department ? [tool.department.id, tool.department.name] : ["shared", "Shared tools"]));
  const groups = [...locations].sort(([first, name], [second, otherName]) =>
    first === "shared" ? -1 : second === "shared" ? 1 : name.localeCompare(otherName));
  return <Shell actor={actor} section="tools">
    <header className="workspace-heading catalog-heading"><h1>Tools</h1></header>
    <LibraryNav section="tools" />
    <div className="tool-directory">
      <div className="tool-directory-search">
        <DepartmentSearchForm action="/tools" label="Search tools" placeholder="Search by tool, task, or department"
          query={query} clearHref={toolDirectoryHref("")} compact />
        {query && <p className="muted" role="status">{tools.length} {tools.length === 1 ? "tool" : "tools"} found</p>}
      </div>
      {groups.map(([id, name]) => <section key={id} className="tool-directory-group" aria-labelledby={`tool-group-${id}`}>
        <h2 id={`tool-group-${id}`}>{name}</h2>
        <ul className="request-form-grid">
          {tools.filter((tool) => (tool.department?.id ?? "shared") === id).map((tool) => <li className="panel tool-directory-card" key={tool.id}>
            <Link className="tool-directory-link" href={withToolContext(tool.href, { toolQuery: query })}
              aria-label={`${tool.name}${tool.department ? ` in ${tool.department.name}` : ""}`}>
              <div><h3>{tool.name}</h3><p>{tool.description}</p></div><span aria-hidden="true">→</span>
            </Link>
            {tool.linkedObject && <Link className="text-link tool-directory-object" href={tool.linkedObject.href}>{tool.linkedObject.name}</Link>}
          </li>)}
        </ul>
      </section>)}
      {!tools.length && <section className="panel process-register-empty">
        <h2>{query ? "No matching tools" : "No tools available yet"}</h2>
        <p>{query ? "Try a different task, tool name, or department." : "Tools will appear when they’re available to your account."}</p>
      </section>}
    </div>
  </Shell>;
}
