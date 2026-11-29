type DepartmentView = "apps" | "library" | "agents";

export type DepartmentSearch = {
  departmentView?: string | string[];
  departmentQuery?: string | string[];
  departmentFilter?: string | string[];
};

export function departmentQuery(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

export function departmentView(value: string | string[] | undefined): DepartmentView | undefined {
  return value === "apps" || value === "library" || value === "agents" ? value : undefined;
}

function searchContext(params: DepartmentSearch) {
  const query = departmentQuery(params.departmentQuery);
  return {
    query,
    view: departmentView(params.departmentView),
    filter: query ? departmentView(params.departmentFilter) : undefined,
  };
}

export function departmentContext(params: DepartmentSearch) {
  const { query, view, filter } = searchContext(params);
  return { departmentQuery: query, departmentView: view, departmentFilter: filter };
}

export function withDepartmentContext(href: string, params: DepartmentSearch) {
  const { query, view, filter } = searchContext(params);
  if (!query && !view) return href;
  const target = new URL(href, "http://localhost");
  if (query) target.searchParams.set("departmentQuery", query);
  if (view) target.searchParams.set("departmentView", view);
  if (filter) target.searchParams.set("departmentFilter", filter);
  return target.pathname + target.search + target.hash;
}

export function departmentBackHref(id: string, defaultView: DepartmentView, params: DepartmentSearch) {
  const { query, view, filter } = searchContext(params);
  const targetView = view ?? defaultView;
  const search = new URLSearchParams();
  if (targetView !== "apps") search.set("view", targetView);
  if (query) search.set("q", query);
  if (filter) search.set("filter", filter);
  const suffix = search.size ? `?${search}` : "";
  return `/modules/${id}${suffix}`;
}

export function departmentBackLabel(params: DepartmentSearch, fallback: string) {
  const { query, view } = searchContext(params);
  if (query) return "Department search";
  if (view) return view[0].toUpperCase() + view.slice(1);
  return fallback;
}
