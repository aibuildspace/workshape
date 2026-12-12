import { catalogSearch, departmentQuery } from "./department-navigation";

export function teamActionHref(domainId: string, actionId: string) {
  return `/team/${domainId}?${new URLSearchParams({ view: "actions", action: actionId })}#action-${actionId}`;
}

export const documentFilters = [
  { id: "active", label: "Active" },
  { id: "pending", label: "Pending review" },
  { id: "approved", label: "Approved" },
  { id: "returned", label: "Returned" },
  { id: "due", label: "Due soon", registryOnly: true },
  { id: "overdue", label: "Overdue", registryOnly: true },
  { id: "archived", label: "Archived" },
  { id: "all", label: "All" },
] as const;

export type DocumentList = {
  query: string;
  filter?: (typeof documentFilters)[number]["id"];
  registry: boolean;
};

export function readDocumentList(query: string | string[] | undefined, filter: string | string[] | undefined,
  registry: boolean): DocumentList {
  const selected = documentFilters.find((entry) => entry.id === filter && (registry || !("registryOnly" in entry)));
  return { query: departmentQuery(query), filter: selected?.id, registry };
}

type DocumentSummary = { title: string; filename: string; description: string; referenceCode: string;
  category: string; ownerName: string | null; archivedAt: string | null; status: string; reviewDueDate: string | null };

export function filterDocumentList<T extends DocumentSummary>(documents: T[], options: DocumentList,
  today: string, dueSoonThrough: string) {
  const { filter = "active", query, registry } = options;
  const matches = catalogSearch(query);
  return documents.filter((item) => {
    if (filter === "archived" && !item.archivedAt) return false;
    if (filter !== "archived" && filter !== "all" && item.archivedAt) return false;
    if (filter === "pending" || filter === "approved" || filter === "returned") {
      if (item.status !== filter) return false;
    }
    if (filter === "due" && (!item.reviewDueDate || item.reviewDueDate < today || item.reviewDueDate > dueSoonThrough)) return false;
    if (filter === "overdue" && (!item.reviewDueDate || item.reviewDueDate >= today)) return false;
    return registry ? matches(item.title, item.filename, item.referenceCode, item.category, item.ownerName ?? "", item.description)
      : matches(item.title, item.filename);
  });
}
