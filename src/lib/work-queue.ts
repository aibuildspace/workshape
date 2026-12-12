import type { Actor } from "./accounts";
import { listPendingAgentReviews, listReturnedAgentFeedback } from "./agents";
import { caseFilters, caseRowsForView, type CaseFilters } from "./case-table";
import { processTitle } from "./process";
import { listTeamWork, workDate } from "./team-tools";
import { teamActionHref } from "./team-views";
import { assignedCaseDepartments, listAssignedProcessQuestions, type listCases } from "./workflow";

type Case = ReturnType<typeof listCases>[number];

export const workKinds = {
  case: "Cases",
  question: "Draft questions",
  agent: "Agent proposals",
  action: "Team actions",
  document: "Documents",
} as const;

export const dueFilters = {
  overdue: "Overdue",
  upcoming: "Next 7 days",
  undated: "No due date",
} as const;

export type WorkFilters = CaseFilters & {
  kind: keyof typeof workKinds | "all";
  department: string;
  due: keyof typeof dueFilters | "all";
};
export type WorkItem = {
  id: string;
  kind: keyof typeof workKinds;
  departmentId?: string | null;
  title: string;
  detail: string;
  href: string;
  due?: string;
  waitingSince?: string;
  caseRow?: Case;
};

export function workFilters(input: Record<string, string | string[] | undefined>, canReview: boolean): WorkFilters {
  const filters = caseFilters(input, canReview);
  if (filters.view !== "assigned") return { ...filters, kind: "all", department: "", due: "all" };
  const kind = typeof input.kind === "string" && Object.hasOwn(workKinds, input.kind) ? input.kind as keyof typeof workKinds : "all";
  return {
    ...filters,
    kind,
    status: kind === "all" || kind === "case" ? filters.status : "all",
    department: typeof input.department === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(input.department) ? input.department : "",
    due: typeof input.due === "string" && Object.hasOwn(dueFilters, input.due) ? input.due as keyof typeof dueFilters : "all",
  };
}

export function workFilterParams(filters: WorkFilters) {
  const params = new URLSearchParams();
  if (filters.view !== "assigned") params.set("view", filters.view);
  if (filters.query) params.set("q", filters.query);
  if (filters.status !== "all") params.set("status", filters.status);
  if (filters.kind !== "all") params.set("kind", filters.kind);
  if (filters.department) params.set("department", filters.department);
  if (filters.due !== "all") params.set("due", filters.due);
  return params;
}

export function caseRowsForWork(actor: Actor, cases: Case[], filters: WorkFilters) {
  const rows = caseRowsForView(cases, filters);
  if (filters.view !== "assigned") return rows;
  if ((filters.kind !== "all" && filters.kind !== "case") || filters.due === "overdue" || filters.due === "upcoming") return [];
  if (!filters.department) return rows;
  const departments = assignedCaseDepartments(actor);
  return rows.filter((row) => departments.get(row.id) === filters.department);
}

export function listAssignedWork(actor: Actor, cases: Case[]) {
  const assigned = cases.filter((item) => item.needsAction);
  const caseDepartments = assigned.length ? assignedCaseDepartments(actor) : new Map<string, string>();
  const team = listTeamWork(actor);
  const items: WorkItem[] = [
    ...assigned.map((item) => ({
      id: item.id, kind: "case" as const, departmentId: caseDepartments.get(item.id), caseRow: item,
      title: processTitle(item.name), waitingSince: item.updatedAt, href: `/cases/${item.id}`,
      detail: item.isRequester ? "Provide information" : item.delegatedByName ?
        `Delegated review from ${item.delegatedByName}` : `Review request from ${item.requesterName}`,
    })),
    ...listAssignedProcessQuestions(actor).map((item) => ({
      id: `question-${item.id}`, kind: "question" as const, departmentId: item.domainId,
      title: processTitle(item.processName), detail: `Answer draft question · ${item.question}`, href: `/questions/${item.id}`,
      due: workDate(new Date(item.expiresAt)),
    })),
    ...team.actions.map((item) => ({
      id: `action-${item.id}`, kind: "action" as const, departmentId: item.domainId,
      title: item.title, detail: "Assigned action", href: teamActionHref(item.domainId, item.id),
      due: item.dueDate ?? undefined, waitingSince: item.updatedAt,
    })),
    ...team.documents.map((item) => ({
      id: `document-${item.id}`, kind: "document" as const, departmentId: item.domainId,
      title: item.title, detail: "Document awaiting review",
      href: `/team/${item.domainId}?view=${item.view}&document=${item.id}#document-details`, waitingSince: item.updatedAt,
    })),
    ...team.dueDocuments.map((item) => ({
      id: `due-${item.id}`, kind: "document" as const, departmentId: item.domainId, title: item.title,
      detail: item.status === "returned" ? "Upload a replacement version" : "Confirm document is current",
      href: `/team/${item.domainId}?view=registry&document=${item.id}#document-details`, due: item.reviewDueDate,
    })),
    ...listPendingAgentReviews(actor).map((agent) => ({
      id: `review-${agent.id}`, kind: "agent" as const, departmentId: agent.domainId,
      title: agent.name, detail: `Review ${agent.pendingCount} ${agent.pendingCount === 1 ? "proposal" : "proposals"}`,
      href: `/agents/${agent.id}#agent-review`,
    })),
    ...listReturnedAgentFeedback(actor).map((agent) => ({
      id: `feedback-${agent.id}`, kind: "agent" as const, departmentId: agent.domainId,
      title: agent.name, detail: `${agent.returnedCount} returned for changes`, href: `/agents/${agent.id}#agent-review`,
    })),
  ];
  return items.sort((left, right) => (left.due ?? "\uffff").localeCompare(right.due ?? "\uffff") ||
    (left.waitingSince ?? "\uffff").localeCompare(right.waitingSince ?? "\uffff") ||
    left.title.localeCompare(right.title) || left.id.localeCompare(right.id));
}

export function filterAssignedWork(items: WorkItem[], filters: WorkFilters, caseRows: Case[],
  departments: ReadonlyMap<string, string>, today = workDate()) {
  const caseIds = new Set(caseRows.map((row) => row.id));
  const weekEnd = new Date(`${today}T00:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 6);
  const lastDay = weekEnd.toISOString().slice(0, 10);
  const query = filters.query.toLocaleLowerCase();

  return items.filter((item) => {
    if (item.kind === "case") return caseIds.has(item.id);
    if (filters.status !== "all" || filters.kind !== "all" && item.kind !== filters.kind) return false;
    if (filters.department && item.departmentId !== filters.department) return false;
    if (filters.due === "overdue" && (!item.due || item.due >= today)) return false;
    if (filters.due === "upcoming" && (!item.due || item.due < today || item.due > lastDay)) return false;
    if (filters.due === "undated" && item.due) return false;
    return !query || [item.title, item.detail, departments.get(item.departmentId ?? "") ?? ""]
      .some((value) => value.toLocaleLowerCase().includes(query));
  });
}
