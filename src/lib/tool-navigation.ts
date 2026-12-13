import { departmentBackHref, departmentContext, departmentQuery, departmentView, withDepartmentContext,
  type DepartmentSearch } from "./department-navigation";

type ToolSearch = DepartmentSearch & { toolQuery?: string | string[] };

export function toolDirectoryHref(query: string) {
  return query ? `/tools?${new URLSearchParams({ q: query })}` : "/tools";
}

export function toolContext(params: ToolSearch) {
  return { ...departmentContext(params), toolQuery: departmentQuery(params.toolQuery) };
}

export type ToolContext = ReturnType<typeof toolContext>;

export function withToolContext(href: string, params: ToolSearch) {
  const path = withDepartmentContext(href, params);
  const query = departmentQuery(params.toolQuery);
  if (!query) return path;
  const url = new URL(path, "http://localhost");
  url.searchParams.set("toolQuery", query);
  return url.pathname + url.search + url.hash;
}

export function toolBack(params: ToolSearch, department?: { id: string; name: string }) {
  if (department && departmentView(params.departmentView)) return {
    href: departmentBackHref(department.id, "library", params),
    label: departmentQuery(params.departmentQuery) ? "Department search" : department.name,
    section: "modules",
  } as const;
  return { href: toolDirectoryHref(departmentQuery(params.toolQuery)), label: "Tools", section: "tools" } as const;
}
