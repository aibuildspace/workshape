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
  directoryScope?: string | string[];
};

export const departmentSettingsTabs = [
  { id: "general", label: "General" },
  { id: "members", label: "Members" },
  { id: "tools", label: "Tools and objects" },
  { id: "forms", label: "Request forms" },
] as const;

export type DepartmentSettingsTab = (typeof departmentSettingsTabs)[number]["id"];

export function departmentSettingsHref(id: string, tab: DepartmentSettingsTab = "general", context: DepartmentSearch = {},
  options?: { rename?: boolean; fromAgent?: boolean; person?: string }) {
  const params = new URLSearchParams();
  if (tab !== "general") params.set("tab", tab);
  if (tab === "members" && options?.person) params.set("person", options.person);
  if (options?.rename) params.set("rename", "1");
  if (options?.fromAgent) params.set("from", "agent");
  return withDepartmentContext(`/modules/${id}/settings${params.size ? `?${params}` : ""}`, context);
}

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

export function departmentDirectoryScope(value: DepartmentSearch["directoryScope"]) {
  return value === "member" ? value : undefined;
}

export function departmentDirectoryHref(value: DepartmentSearch["directoryQuery"], scope?: DepartmentSearch["directoryScope"]) {
  const query = departmentQuery(value);
  const search = new URLSearchParams();
  if (query) search.set("q", query);
  const directoryScope = departmentDirectoryScope(scope);
  if (directoryScope) search.set("scope", directoryScope);
  return search.size ? `/modules?${search}` : "/modules";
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
  return { departmentQuery: query, departmentView: view, departmentFilter: filter,
    directoryQuery: departmentQuery(params.directoryQuery), directoryScope: departmentDirectoryScope(params.directoryScope) };
}

export function withDepartmentContext(href: string, params: DepartmentSearch) {
  const { query, view, filter } = searchContext(params);
  const directoryQuery = departmentQuery(params.directoryQuery);
  const directoryScope = departmentDirectoryScope(params.directoryScope);
  if (!query && !view && !directoryQuery && !directoryScope) return href;
  const target = new URL(href, "http://localhost");
  if (query) target.searchParams.set("departmentQuery", query);
  if (view) target.searchParams.set("departmentView", view);
  if (filter) target.searchParams.set("departmentFilter", filter);
  if (directoryQuery) target.searchParams.set("directoryQuery", directoryQuery);
  if (directoryScope) target.searchParams.set("directoryScope", directoryScope);
  return target.pathname + target.search + target.hash;
}

export function departmentBackHref(id: string, defaultView: DepartmentView, params: DepartmentSearch) {
  const { query, view, filter } = searchContext(params);
  const targetView = view ?? defaultView;
  const search = new URLSearchParams();
  if (targetView !== "apps" || view === "apps") search.set("view", targetView);
  if (query) search.set("q", query);
  if (filter) search.set("filter", filter);
  const directoryQuery = departmentQuery(params.directoryQuery);
  if (directoryQuery) search.set("directoryQuery", directoryQuery);
  const directoryScope = departmentDirectoryScope(params.directoryScope);
  if (directoryScope) search.set("directoryScope", directoryScope);
  const suffix = search.size ? `?${search}` : "";
  return `/modules/${id}${suffix}`;
}

export function departmentBackLabel(params: DepartmentSearch, fallback: string) {
  const { query, view } = searchContext(params);
  if (query) return "Department search";
  if (view) return { apps: "Request forms", processes: "Process maps", library: "Tools", agents: "Agents" }[view];
  return fallback;
}
