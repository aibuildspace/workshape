import { departmentQuery } from "./department-navigation";

export const appRegisterFilters = [
  { id: "all", label: "All" },
  { id: "published", label: "Published" },
  { id: "needs-publishing", label: "Needs publishing" },
] as const;

type AppFilter = (typeof appRegisterFilters)[number]["id"];
export type AppRegisterSelection = { query: string; filter: AppFilter };
export type AppRegisterOrigin = "app-register" | "app-manage" | "app-map";
type Params = Record<string, string | string[] | undefined>;

export function appRegisterFiltersFrom(params: Params): AppRegisterSelection {
  const filter = appRegisterFilters.find(({ id }) => id === params.status)?.id ?? "all";
  return { query: departmentQuery(params.q), filter };
}

export function appRegisterHref({ query, filter }: AppRegisterSelection, options?: { view: "manage" | "map"; processId?: string }) {
  const params = new URLSearchParams();
  if (options) params.set("view", options.view);
  if (options?.view === "map" && options.processId) params.set("process", options.processId);
  if (query) params.set("q", query);
  if (filter !== "all") params.set("status", filter);
  return params.size ? `/processes?${params}` : "/processes";
}

export const publishedAppRegisterHref = appRegisterHref({ query: "", filter: "published" });

export function appRegisterResourceHref(href: string, { query, filter }: AppRegisterSelection, from: AppRegisterOrigin = "app-register") {
  const target = new URL(href, "http://localhost");
  target.searchParams.set("from", from);
  if (query) target.searchParams.set("appQuery", query);
  if (filter !== "all") target.searchParams.set("appStatus", filter);
  return target.pathname + target.search + target.hash;
}

export function appRegisterReturn(context: Params, processId?: string) {
  const from = context.from;
  if (from !== "app-register" && from !== "app-map" && from !== "app-manage") return;
  const filters = appRegisterFiltersFrom({ q: context.appQuery, status: context.appStatus });
  if (from === "app-map") return { href: appRegisterHref(filters, { view: "map", processId }), label: "Form map", filters, from } as const;
  if (from === "app-manage") return { href: appRegisterHref(filters, { view: "manage" }), label: "Manage forms", filters, from } as const;
  return { href: appRegisterHref(filters), label: "Request forms", filters, from } as const;
}
