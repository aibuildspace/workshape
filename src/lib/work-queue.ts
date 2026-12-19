import type { Actor } from "./accounts";
import { listPendingAgentReviews, listReturnedAgentFeedback } from "./agents";
import { caseFilters, caseRowsForView, type CaseFilters } from "./case-table";
import { assignedFinanceVariances } from "./finance";
import { assignedLifecycleWork } from "./hr-lifecycle";
import { lifecycleLabels, planReference } from "./hr-lifecycle-fields";
import { assignedPayrollWork } from "./payroll";
import { assignedRecruitmentWork } from "./recruitment";
import { hrQueue } from "./hris";
import { assignedMapRuns } from "./map-runs";
import { assignedProjectTasks } from "./projects";
import { libraryToolManifest } from "./tool-manifests";
import { processTitle } from "./process";
import { listTeamWork, workDate } from "./team-tools";
import { deskDestination, readDeskFilters, teamActionHref } from "./team-views";
import type { WorkOrigin } from "./work-navigation";
import { assignedCaseDepartments, listAssignedProcessQuestions, type listCases } from "./workflow";

type Case = ReturnType<typeof listCases>[number];

export const workKinds = {
  case: "Cases",
  question: "Draft questions",
  agent: "Agent proposals",
  action: "Team actions",
  project: "Project tasks",
  run: "Process steps",
  hris: "Leave and time",
  document: "Documents",
  finance: "Finance variances",
  lifecycle: "Employee transitions",
  payroll: "Payroll payments",
  recruitment: "Recruitment reviews",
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

export function workQueueHref(filters: WorkFilters) {
  const params = workFilterParams(filters);
  return params.size ? `/work?${params}` : "/work";
}

export function workReturn(query: { from?: string | string[]; return?: string | string[] }):
  { href: string; label: string; origin: WorkOrigin } | undefined {
  const view = query.from;
  if (view === "home") return { href: "/", label: "Home", origin: { from: "home" } };
  const input = typeof query.return === "string" && query.return.length <= 1400
    ? Object.fromEntries(new URLSearchParams(query.return)) : {};
  if (view === "desk" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.department))
    return deskDestination(input.department, readDeskFilters(input));
  if (view !== "assigned" && view !== "mine" && view !== "history") return undefined;
  const filters = workFilters({ ...input, view }, true);
  const origin: WorkOrigin = { from: view, return: workFilterParams(filters).toString() || undefined };
  return { href: workQueueHref(filters), label: view === "mine" ? "My requests" : view === "history" ? "Review cases" : "Work queue", origin };
}

export function workDeadline(due: string | undefined, today: string) {
  if (!due) return "undated";
  if (due < today) return "overdue";
  if (due === today) return "today";
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 6);
  return due <= end.toISOString().slice(0, 10) ? "upcoming" : "later";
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
      detail: item.service ? `${item.service.type} · ${item.service.urgency} · ${item.service.summary} · ${item.isRequester ? "Provide information" : item.requesterName}`
        : item.isRequester ? "Provide information" : item.delegatedByName ?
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
    ...hrQueue(actor).map(item => ({
      id: `hris-${item.id}`, kind: "hris" as const, departmentId: item.domainId,
      title: `Review ${item.name} · ${item.kind}`, detail: `From ${item.start}`, waitingSince: item.submitted,
      href: `/team/${item.domainId}?view=hris&tab=team&day=${item.start}#hr-entry-${item.id}`,
    })),
    ...assignedMapRuns(actor).map(item => ({
      id: `run-${item.id}`, kind: "run" as const, departmentId: item.domainId, title: item.title,
      detail: `${item.process} · ${item.step}`, waitingSince: item.since, href: `/runs/${item.id}`,
    })),
    ...assignedProjectTasks(actor).map(item => ({
      id: `project-${item.id}`, kind: "project" as const, departmentId: item.domainId,
      title: item.title, detail: `${item.project} · ${libraryToolManifest("project-management").workflow.states[item.status]}`,
      href: `/team/${item.domainId}?view=projects&project=${item.projectId}&task=${item.id}`,
      due: item.due ?? undefined, waitingSince: item.updatedAt,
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
    ...assignedFinanceVariances(actor).map((item) => ({
      id: `variance-${item.id}`, kind: "finance" as const, departmentId: item.domainId,
      title: `${item.account} / ${item.costCenter}`, detail: `Review variance · ${item.period}`, waitingSince: item.createdAt,
      href: `/finance/${item.domainId}?view=close&period=${item.period}&variance=${item.id}#variance-${item.id}`,
    })),
    ...assignedLifecycleWork(actor).map((item) => ({
      id: `lifecycle-${item.id}`, kind: "lifecycle" as const, departmentId: item.domainId,
      title: `${planReference(item.planId)} · ${item.title}`, detail: lifecycleLabels[item.kind], due: item.due,
      href: `/hr/${item.domainId}?task=${item.id}`,
    })),
    ...assignedPayrollWork(actor).map(({ domainId, ...item }) => ({
      ...item, id: `payroll-${item.id}`, kind: "payroll" as const, departmentId: domainId,
    })),
    ...assignedRecruitmentWork(actor).map(({ domainId, ...item }) => ({ ...item, id: `recruitment-${item.id}`, kind: "recruitment" as const, departmentId: domainId })),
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
  const query = filters.query.toLocaleLowerCase();

  return items.filter((item) => {
    if (item.kind === "case") return caseIds.has(item.id);
    if (filters.status !== "all" || filters.kind !== "all" && item.kind !== filters.kind) return false;
    if (filters.department && item.departmentId !== filters.department) return false;
    if (filters.due !== "all") {
      const deadline = workDeadline(item.due, today);
      if (deadline !== filters.due && !(deadline === "today" && filters.due === "upcoming")) return false;
    }
    return !query || [item.title, item.detail, departments.get(item.departmentId ?? "") ?? ""]
      .some((value) => value.toLocaleLowerCase().includes(query));
  });
}
