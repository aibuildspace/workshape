export type DepartmentRenameDraft = { domainId: string; currentName: string; name: string };

export function departmentRenameDraftKey(actorId: string, domainId: string) {
  return `workshape-department-rename:${actorId}:${domainId}`;
}

type DepartmentView = "apps" | "processes" | "library" | "agents";

export type DepartmentSearch = {
  departmentView?: string | string[];
  departmentQuery?: string | string[];
  departmentFilter?: string | string[];
  directoryQuery?: string | string[];
};

export function departmentQuery(value: string | string[] | undefined) {
  return typeof value === "string" ? value.trim().slice(0, 100) : "";
}

export function catalogSearch(query: string) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  return (...fields: string[]) => {
    const text = fields.join(" ").toLowerCase();
    return terms.every((term) => text.includes(term));
  };
}

export function departmentDirectoryHref(value: DepartmentSearch["directoryQuery"]) {
  const query = departmentQuery(value);
  return query ? `/modules?${new URLSearchParams({ q: query })}` : "/modules";
}

export function departmentView(value: string | string[] | undefined): DepartmentView | undefined {
  return value === "apps" || value === "processes" || value === "library" || value === "agents" ? value : undefined;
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
  return { departmentQuery: query, departmentView: view, departmentFilter: filter, directoryQuery: departmentQuery(params.directoryQuery) };
}

export function withDepartmentContext(href: string, params: DepartmentSearch) {
  const { query, view, filter } = searchContext(params);
  const directoryQuery = departmentQuery(params.directoryQuery);
  if (!query && !view && !directoryQuery) return href;
  const target = new URL(href, "http://localhost");
  if (query) target.searchParams.set("departmentQuery", query);
  if (view) target.searchParams.set("departmentView", view);
  if (filter) target.searchParams.set("departmentFilter", filter);
  if (directoryQuery) target.searchParams.set("directoryQuery", directoryQuery);
  return target.pathname + target.search + target.hash;
}

export function departmentBackHref(id: string, defaultView: DepartmentView, params: DepartmentSearch) {
  const { query, view, filter } = searchContext(params);
  const targetView = view ?? defaultView;
  const search = new URLSearchParams();
  if (targetView !== "apps") search.set("view", targetView);
  if (query) search.set("q", query);
  if (filter) search.set("filter", filter);
  const directoryQuery = departmentQuery(params.directoryQuery);
  if (directoryQuery) search.set("directoryQuery", directoryQuery);
  const suffix = search.size ? `?${search}` : "";
  return `/modules/${id}${suffix}`;
}

export function departmentBackLabel(params: DepartmentSearch, fallback: string) {
  const { query, view } = searchContext(params);
  if (query) return "Department search";
  if (view) return { apps: "Apps", processes: "Process maps", library: "Library", agents: "Agents" }[view];
  return fallback;
}
