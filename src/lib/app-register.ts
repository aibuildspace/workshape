import { departmentQuery } from "./department-navigation";

export const appRegisterFilters = [
  { id: "all", label: "All" },
  { id: "published", label: "Published" },
  { id: "needs-publishing", label: "Needs publishing" },
] as const;

type AppFilter = (typeof appRegisterFilters)[number]["id"];
export type AppRegisterSelection = { query: string; filter: AppFilter };
type Params = Record<string, string | string[] | undefined>;

export function appRegisterFiltersFrom(params: Params): AppRegisterSelection {
  const filter = appRegisterFilters.find(({ id }) => id === params.status)?.id ?? "all";
  return { query: departmentQuery(params.q), filter };
}

export function appRegisterHref({ query, filter }: AppRegisterSelection, map?: { processId?: string }) {
  const params = new URLSearchParams();
  if (map) params.set("view", "map");
  if (map?.processId) params.set("process", map.processId);
  if (query) params.set("q", query);
  if (filter !== "all") params.set("status", filter);
  return params.size ? `/processes?${params}` : "/processes";
}

export const publishedAppRegisterHref = appRegisterHref({ query: "", filter: "published" });

export function appRegisterResourceHref(href: string, { query, filter }: AppRegisterSelection, from: "app-register" | "app-map" = "app-register") {
  const target = new URL(href, "http://localhost");
  target.searchParams.set("from", from);
  if (query) target.searchParams.set("appQuery", query);
  if (filter !== "all") target.searchParams.set("appStatus", filter);
  return target.pathname + target.search + target.hash;
}

export function appRegisterReturn(context: Params, processId?: string) {
  const from = context.from;
  if (from !== "app-register" && from !== "app-map") return;
  const filters = appRegisterFiltersFrom({ q: context.appQuery, status: context.appStatus });
  const map = from === "app-map";
  return { href: appRegisterHref(filters, map ? { processId } : undefined), label: map ? "App map" : "App register",
    filters, from } as const;
}
