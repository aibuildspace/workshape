import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { checklistItem, lifecycleDueDate, lifecycleKinds, type LifecycleKind } from "./hr-lifecycle-fields";
import { employeeList } from "./organisation";
import { domainGrant, WorkflowError } from "./workflow";

const unavailable = () => new WorkflowError("This HR workspace or record is unavailable.", 404);
type PlanStatus = "open" | "completed" | "cancelled";
type EventAction = "created" | "assigned" | "completed" | "finished" | "cancelled";

type Plan = {
  id: string; employeeName: string; kind: LifecycleKind; targetDate: string; status: PlanStatus; createdAt: string;
};
type Task = {
  id: string; title: string; dueDate: string; assigneeId: string; assigneeName: string; revision: number; completedAt: string | null;
};
type AssignedTask = Pick<Task, "id" | "title" | "dueDate" | "revision"> & {
  planId: string; employeeName: string; kind: LifecycleKind; targetDate: string; status: PlanStatus; completedAt: string | null;
};

export function isLifecycleCoordinator(actor: Actor, grant: ReturnType<typeof domainGrant>) {
  return grant?.role === "admin" && (actor.role === "hr" || actor.role === "function_owner");
}

function scope(actor: Actor, domainId: string) {
  const domain = db().prepare(`SELECT d.id, d.name FROM domains d JOIN module_tools t
    ON t.domain_id = d.id AND t.tool_id = 'employee-lifecycle' WHERE d.id = ?`).get(domainId) as
    { id: string; name: string } | undefined;
  const grant = domainGrant(actor, domainId);
  if (!domain || !grant) throw unavailable();
  return { ...domain, canManage: isLifecycleCoordinator(actor, grant) };
}

export function requireLifecycleCoordinator(actor: Actor, domainId: string) {
  const domain = scope(actor, domainId);
  if (!domain.canManage) throw unavailable();
  return domain;
}

export function lifecycleDepartments(actor: Actor) {
  const rows = db().prepare(`SELECT d.id, d.name FROM domains d JOIN module_tools t
    ON t.domain_id = d.id AND t.tool_id = 'employee-lifecycle' ORDER BY d.name COLLATE NOCASE`).all() as
    { id: string; name: string }[];
  return rows.filter(({ id }) => Boolean(domainGrant(actor, id)));
}

function eligibleAssignees(domainId: string) {
  return (db().prepare(`SELECT u.id, u.name FROM users u
    WHERE u.role = 'function_owner' OR EXISTS
      (SELECT 1 FROM domain_memberships m WHERE m.domain_id = ? AND m.user_id = u.id)
    ORDER BY u.name COLLATE NOCASE, u.id`).all(domainId) as { id: string; name: string }[]).map((person) => ({ ...person }));
}

function activeEmployees(actor: Actor) {
  return employeeList(actor).people.filter(({ archived }) => !archived)
    .map(({ id, name, jobTitle }) => ({ id, name, jobTitle }));
}

export function lifecyclePlanOptions(actor: Actor, domainId: string) {
  requireLifecycleCoordinator(actor, domainId);
  return { employees: activeEmployees(actor), assignees: eligibleAssignees(domainId) };
}

const planColumns = `p.id, p.employee_name AS employeeName, p.kind, p.target_date AS targetDate, p.status, p.created_at AS createdAt`;
const assignedColumns = `t.id, t.plan_id AS planId, t.title, t.due_date AS dueDate, t.revision, t.completed_at AS completedAt,
  p.employee_name AS employeeName, p.kind, p.target_date AS targetDate, p.status`;

export function lifecycleWorkspace(actor: Actor, domainId: string) {
  const domain = scope(actor, domainId);
  const plans = domain.canManage ? db().prepare(`SELECT ${planColumns},
    (SELECT COUNT(*) FROM hr_lifecycle_tasks t WHERE t.plan_id = p.id) AS total,
    (SELECT COUNT(*) FROM hr_lifecycle_tasks t WHERE t.plan_id = p.id AND t.completed_at IS NOT NULL) AS completed
    FROM hr_lifecycle_plans p WHERE p.domain_id = ?
    ORDER BY p.status <> 'open', p.target_date, p.created_at DESC LIMIT 100`).all(domainId) as
    (Plan & { total: number; completed: number })[] : [];
  const mine = db().prepare(`SELECT ${assignedColumns} FROM hr_lifecycle_tasks t
    JOIN hr_lifecycle_plans p ON p.id = t.plan_id WHERE p.domain_id = ? AND t.assignee_id = ?
    AND p.status = 'open' AND t.completed_at IS NULL ORDER BY t.due_date, t.position, t.id LIMIT 100`)
    .all(domainId, actor.id) as AssignedTask[];
  return { domain, plans, mine };
}

export function lifecyclePlanDetail(actor: Actor, domainId: string, id: string) {
  requireLifecycleCoordinator(actor, domainId);
  const plan = db().prepare(`SELECT ${planColumns} FROM hr_lifecycle_plans p WHERE p.domain_id = ? AND p.id = ?`)
    .get(domainId, id) as Plan | undefined;
  if (!plan) throw unavailable();
  const tasks = db().prepare(`SELECT t.id, t.title, t.due_date AS dueDate, t.assignee_id AS assigneeId,
    u.name AS assigneeName, t.revision, t.completed_at AS completedAt FROM hr_lifecycle_tasks t
    JOIN users u ON u.id = t.assignee_id WHERE t.plan_id = ? ORDER BY t.position`).all(plan.id) as Task[];
  const events = db().prepare(`SELECT e.id, e.action, u.name AS actorName, a.name AS assigneeName, t.title,
    e.created_at AS createdAt FROM hr_lifecycle_events e JOIN users u ON u.id = e.actor_id
    LEFT JOIN users a ON a.id = e.assignee_id LEFT JOIN hr_lifecycle_tasks t ON t.id = e.task_id
    WHERE e.plan_id = ? ORDER BY e.id DESC LIMIT 100`).all(plan.id) as {
      id: number; action: EventAction; actorName: string; assigneeName: string | null; title: string | null; createdAt: string;
    }[];
  return { plan, tasks, events, assignees: plan.status === "open" ? eligibleAssignees(domainId) : [] };
}

export function lifecycleTaskDetail(actor: Actor, domainId: string, id: string) {
  scope(actor, domainId);
  const task = db().prepare(`SELECT ${assignedColumns} FROM hr_lifecycle_tasks t JOIN hr_lifecycle_plans p ON p.id = t.plan_id
    WHERE p.domain_id = ? AND t.id = ? AND t.assignee_id = ?`).get(domainId, id, actor.id) as AssignedTask | undefined;
  if (!task) throw unavailable();
  return task;
}

export function assignedLifecycleWork(actor: Actor) {
  const tasks = db().prepare(`SELECT t.id, t.plan_id AS planId, t.title, t.due_date AS due, p.kind, p.domain_id AS domainId
    FROM hr_lifecycle_tasks t JOIN hr_lifecycle_plans p ON p.id = t.plan_id AND p.status = 'open'
    JOIN module_tools mt ON mt.domain_id = p.domain_id AND mt.tool_id = 'employee-lifecycle'
    WHERE t.assignee_id = ? AND t.completed_at IS NULL`).all(actor.id) as {
      id: string; planId: string; title: string; due: string; kind: LifecycleKind; domainId: string;
    }[];
  return tasks.filter(({ domainId }) => Boolean(domainGrant(actor, domainId)));
}

const createInput = z.object({
  id: z.uuid(), employeeId: z.uuid(), kind: z.enum(lifecycleKinds), targetDate: z.iso.date(),
  tasks: z.array(checklistItem.extend({ assigneeId: z.uuid() }).strict()).min(1).max(20),
}).strict();

function event(planId: string, action: EventAction, actor: Actor, taskId?: string, assigneeId?: string) {
  db().prepare(`INSERT INTO hr_lifecycle_events (plan_id, task_id, action, actor_id, assignee_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?)`).run(planId, taskId ?? null, action, actor.id, assigneeId ?? null, new Date().toISOString());
}

export function createLifecyclePlan(actor: Actor, domainId: string, input: unknown) {
  requireLifecycleCoordinator(actor, domainId);
  const parsed = createInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Choose an employee, a target date, and at least one task with an assignee.");
  const { id, employeeId, kind, targetDate, tasks } = parsed.data;
  const hash = createHash("sha256").update(JSON.stringify({ employeeId, kind, targetDate, tasks })).digest("hex");
  return transaction(() => {
    requireLifecycleCoordinator(actor, domainId);
    const existing = db().prepare("SELECT input_hash AS hash FROM hr_lifecycle_plans WHERE id = ? AND domain_id = ? AND created_by = ?")
      .get(id, domainId, actor.id) as { hash: string } | undefined;
    if (existing?.hash === hash) return id;
    if (existing) throw new WorkflowError("This plan has already been saved. Open it from the plan list.", 409);
    const employee = activeEmployees(actor).find((person) => person.id === employeeId);
    if (!employee) throw new WorkflowError("Choose an active employee from the directory.");
    if (db().prepare(`SELECT 1 FROM hr_lifecycle_plans WHERE domain_id = ? AND employee_id = ? AND kind = ? AND status = 'open'`)
      .get(domainId, employeeId, kind)) throw new WorkflowError("This employee already has an open plan of this type in the department.", 409);
    const eligible = new Set(eligibleAssignees(domainId).map(({ id }) => id));
    const dated = tasks.map((task) => ({ ...task, due: lifecycleDueDate(targetDate, task.offset) }));
    if (!lifecycleDueDate(targetDate, 0) || dated.some(({ due }) => !due))
      throw new WorkflowError("Choose a target date that gives every task a valid due date.");
    if (dated.some(({ assigneeId }) => !eligible.has(assigneeId)))
      throw new WorkflowError("Choose current department members as task assignees.");
    db().prepare(`INSERT INTO hr_lifecycle_plans (id, domain_id, employee_id, employee_name, kind, target_date, created_by, created_at, input_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, domainId, employeeId, employee.name, kind, targetDate, actor.id, new Date().toISOString(), hash);
    event(id, "created", actor);
    const insert = db().prepare(`INSERT INTO hr_lifecycle_tasks (id, plan_id, position, title, due_date, assignee_id)
      VALUES (?, ?, ?, ?, ?, ?)`);
    dated.forEach(({ title, due, assigneeId }, position) => {
      const taskId = randomUUID();
      insert.run(taskId, id, position, title, due, assigneeId);
      event(id, "assigned", actor, taskId, assigneeId);
    });
    return id;
  });
}

const taskFields = { id: z.uuid(), revision: z.number().int().positive() };
const taskUpdate = z.discriminatedUnion("action", [
  z.object({ ...taskFields, action: z.literal("complete") }).strict(),
  z.object({ ...taskFields, action: z.literal("reassign"), assigneeId: z.uuid() }).strict(),
]);

export function changeLifecycleTask(actor: Actor, domainId: string, input: unknown) {
  const parsed = taskUpdate.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Reload the task and try again.");
  const change = parsed.data;
  return transaction(() => {
    const domain = scope(actor, domainId);
    const task = db().prepare(`SELECT t.plan_id AS planId, t.assignee_id AS assigneeId, t.revision, t.completed_at AS completedAt, p.status
      FROM hr_lifecycle_tasks t JOIN hr_lifecycle_plans p ON p.id = t.plan_id WHERE p.domain_id = ? AND t.id = ?`)
      .get(domainId, change.id) as { planId: string; assigneeId: string; revision: number; completedAt: string | null; status: PlanStatus } | undefined;
    if (!task || (!domain.canManage && (change.action !== "complete" || task.assigneeId !== actor.id))) throw unavailable();
    if (task.status !== "open" || task.completedAt || task.revision !== change.revision)
      throw new WorkflowError("This task changed. Refresh the page before taking action.", 409);
    if (change.action === "reassign") {
      if (!eligibleAssignees(domainId).some(({ id }) => id === change.assigneeId))
        throw new WorkflowError("Choose a current department member as assignee.");
      if (task.assigneeId === change.assigneeId) return;
      db().prepare("UPDATE hr_lifecycle_tasks SET assignee_id = ?, revision = revision + 1 WHERE id = ?")
        .run(change.assigneeId, change.id);
      event(task.planId, "assigned", actor, change.id, change.assigneeId);
      return;
    }
    db().prepare("UPDATE hr_lifecycle_tasks SET completed_at = ?, completed_by = ?, revision = revision + 1 WHERE id = ?")
      .run(new Date().toISOString(), actor.id, change.id);
    event(task.planId, "completed", actor, change.id);
    if (!db().prepare("SELECT 1 FROM hr_lifecycle_tasks WHERE plan_id = ? AND completed_at IS NULL").get(task.planId)) {
      db().prepare("UPDATE hr_lifecycle_plans SET status = 'completed' WHERE id = ?").run(task.planId);
      event(task.planId, "finished", actor);
    }
  });
}

export function cancelLifecyclePlan(actor: Actor, domainId: string, id: string) {
  if (!z.uuid().safeParse(id).success) throw unavailable();
  return transaction(() => {
    requireLifecycleCoordinator(actor, domainId);
    const plan = db().prepare("SELECT status FROM hr_lifecycle_plans WHERE domain_id = ? AND id = ?").get(domainId, id) as
      { status: PlanStatus } | undefined;
    if (!plan) throw unavailable();
    if (plan.status === "cancelled") return;
    if (plan.status !== "open") throw new WorkflowError("This plan is already complete.", 409);
    db().prepare("UPDATE hr_lifecycle_plans SET status = 'cancelled' WHERE id = ?").run(id);
    event(id, "cancelled", actor);
  });
}
