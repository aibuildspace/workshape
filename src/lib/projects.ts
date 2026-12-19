import { randomUUID } from "node:crypto";
import { z } from "zod";
import { accountById, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { projectStreams, taskKinds, taskPriorities, taskStates } from "./project-fields";
import { actionInput, teamAssignees, teamToolScope, workDate } from "./team-tools";
import { canReadDomain, WorkflowError } from "./workflow";

const unavailable = () => new WorkflowError("This project or task is unavailable or you do not have access.", 404);
const stale = () => new WorkflowError("This record changed. Reload to review the latest version before saving.", 409);
const plan = z.strictObject({ name: z.string().trim().min(2).max(120), goal: z.string().trim().max(1000),
  targetDate: z.iso.date().nullable(), leadId: z.uuid() });
const task = z.strictObject({ ...actionInput.shape, stream: z.enum(projectStreams), kind: z.enum(taskKinds), priority: z.enum(taskPriorities) });
const revision = z.number().int().positive();
export const projectChange = z.discriminatedUnion("operation", [
  z.strictObject({ operation: z.literal("create"), ...plan.shape }),
  z.strictObject({ operation: z.literal("edit"), projectId: z.uuid(), revision, ...plan.shape }),
  z.strictObject({ operation: z.enum(["close", "reopen"]), projectId: z.uuid(), revision }),
  z.strictObject({ operation: z.literal("add"), projectId: z.uuid(), ...task.shape }),
  z.strictObject({ operation: z.literal("update"), projectId: z.uuid(), taskId: z.uuid(), revision,
    status: z.enum(taskStates), note: z.string().trim().max(1000), changes: task.optional() }),
]);

function access(actor: Actor, domainId: string) {
  const current = accountById(actor.id);
  if (!current || !z.uuid().safeParse(domainId).success) throw unavailable();
  return { current, domain: teamToolScope(current, domainId, "project-management") };
}

function checkMember(domainId: string, id: string) {
  const user = accountById(id);
  if (!user || !canReadDomain(user, domainId)) throw new WorkflowError("Choose a current department member.");
}

type Project = z.infer<typeof plan> & { id: string; lead: string; closed: number; revision: number };
type Task = z.infer<typeof task> & { id: string; assignee: string; status: typeof taskStates[number]; revision: number };
type ProjectEvent = { id: number; taskId: string | null; actor: string; owner: string; kind: string;
  status: Task["status"] | null; note: string; at: string };

function readProject(domainId: string, projectId: string) {
  const project = db().prepare(`SELECT p.id, p.name, p.goal, p.lead_id AS leadId, u.name AS lead,
    p.target_date AS targetDate, p.closed, p.revision FROM team_projects p JOIN users u ON u.id = p.lead_id
    WHERE p.id = ? AND p.domain_id = ?`).get(projectId, domainId) as Project | undefined;
  if (!project) throw unavailable();
  return project;
}

export function projectWorkspace(actor: Actor, domainId: string, projectId?: unknown, taskId?: unknown) {
  const { current, domain } = access(actor, domainId);
  const today = workDate();
  const people = teamAssignees(current, domainId, "project-management");
  const common = { domain, today, people, userId: current.id };
  if (projectId === undefined && taskId === undefined) {
    const projects = db().prepare(`SELECT p.id, p.name, p.target_date AS targetDate, p.closed, u.name AS lead,
      count(t.id) AS total, count(*) FILTER (WHERE t.status = 'done') AS done,
      count(*) FILTER (WHERE t.status = 'blocked') AS blocked,
      count(*) FILTER (WHERE t.status <> 'done' AND t.due_date < ?) AS overdue
      FROM team_projects p JOIN users u ON u.id = p.lead_id LEFT JOIN project_tasks t ON t.project_id = p.id
      WHERE p.domain_id = ? GROUP BY p.id ORDER BY p.closed, p.target_date IS NULL, p.target_date, p.name COLLATE NOCASE`)
      .all(today, domainId) as (Pick<Project, "id" | "name" | "targetDate" | "closed" | "lead"> &
        { total: number; done: number; blocked: number; overdue: number })[];
    return { ...common, projects, project: null };
  }
  if (typeof projectId !== "string" || !z.uuid().safeParse(projectId).success) throw unavailable();
  const project = readProject(domainId, projectId);
  const tasks = db().prepare(`SELECT t.id, t.title, t.details, t.stream, t.kind, t.priority, t.status,
    t.assignee_id AS assigneeId, u.name AS assignee, t.due_date AS dueDate, t.revision
    FROM project_tasks t JOIN users u ON u.id = t.assignee_id WHERE t.project_id = ?
    ORDER BY t.due_date IS NULL, t.due_date, CASE t.priority WHEN 'High' THEN 0 WHEN 'Normal' THEN 1 ELSE 2 END, t.rowid`)
    .all(project.id) as Task[];
  const focus = tasks.find(t => t.id === taskId);
  if (taskId !== undefined && !focus) throw unavailable();
  const events = db().prepare(`SELECT e.id, e.task_id AS taskId, a.name AS actor, u.name AS owner, e.kind,
    e.status, e.note, e.created_at AS at FROM project_events e JOIN users a ON a.id = e.actor_id
    JOIN users u ON u.id = e.owner_id WHERE e.project_id = ? ORDER BY e.id DESC`).all(project.id) as ProjectEvent[];
  const history = new Map<string | null, ProjectEvent[]>();
  for (const event of events) {
    const list = history.get(event.taskId) ?? [];
    list.push(event);
    history.set(event.taskId, list);
  }
  return { ...common, project, canPlan: domain.canManage || project.leadId === current.id, focusId: focus?.id,
    events: history.get(null) ?? [], tasks: tasks.map(t => ({ ...t, events: history.get(t.id) ?? [] })) };
}

export function assignedProjectTasks(actor: Actor) {
  const current = accountById(actor.id);
  if (!current) return [];
  const rows = db().prepare(`SELECT t.id, t.title, t.due_date AS due, t.updated_at AS updatedAt, t.status,
    p.id AS projectId, p.name AS project, p.domain_id AS domainId FROM project_tasks t
    JOIN team_projects p ON p.id = t.project_id JOIN module_tools m ON m.domain_id = p.domain_id
    AND m.tool_id = 'project-management' WHERE t.assignee_id = ? AND t.status <> 'done' AND p.closed = 0`)
    .all(current.id) as { id: string; title: string; due: string | null; updatedAt: string; status: Task["status"];
      projectId: string; project: string; domainId: string }[];
  return rows.filter(row => canReadDomain(current, row.domainId));
}

export function saveProjectChange(actor: Actor, domainId: string, raw: unknown) {
  const parsed = projectChange.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the name, assignee, dates and text lengths.");
  const input = parsed.data;
  return transaction(() => {
    const { current, domain } = access(actor, domainId);
    const projectId = input.operation === "create" ? randomUUID() : input.projectId;
    const at = new Date().toISOString();
    function record(kind: string, ownerId: string, taskId: string | null = null, status: Task["status"] | null = null, note = "") {
      db().prepare(`INSERT INTO project_events (project_id, task_id, actor_id, kind, status, owner_id, note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(projectId, taskId, current.id, kind, status, ownerId, note, at);
      return { projectId, taskId };
    }
    if (input.operation === "create") {
      checkMember(domainId, input.leadId);
      db().prepare(`INSERT INTO team_projects (id, domain_id, name, goal, lead_id, target_date)
        VALUES (?, ?, ?, ?, ?, ?)`).run(projectId, domainId, input.name, input.goal, input.leadId, input.targetDate);
      return record("created project", input.leadId);
    }
    const project = readProject(domainId, projectId);
    const canPlan = domain.canManage || project.leadId === current.id;
    if (input.operation !== "add" && input.operation !== "update") {
      if (!canPlan) throw unavailable();
      if (input.revision !== project.revision || Boolean(project.closed) !== (input.operation === "reopen")) throw stale();
      if (input.operation === "edit") {
        checkMember(domainId, input.leadId);
        db().prepare(`UPDATE team_projects SET name = ?, goal = ?, target_date = ?, lead_id = ?, revision = revision + 1
          WHERE id = ?`).run(input.name, input.goal, input.targetDate, input.leadId, projectId);
        return record("edited project", input.leadId);
      }
      const close = input.operation === "close";
      if (close && db().prepare("SELECT 1 FROM project_tasks WHERE project_id = ? AND status <> 'done'").get(projectId))
        throw new WorkflowError("Finish all open tasks before closing the project.");
      db().prepare("UPDATE team_projects SET closed = ?, revision = revision + 1 WHERE id = ?").run(Number(close), projectId);
      return record(close ? "closed project" : "reopened project", project.leadId);
    }
    if (project.closed) throw new WorkflowError("Reopen the project before changing tasks.");
    if (input.operation === "add") {
      checkMember(domainId, input.assigneeId);
      const taskId = randomUUID();
      db().prepare(`INSERT INTO project_tasks (id, project_id, title, details, stream, kind, priority, assignee_id, due_date, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(taskId, projectId, input.title, input.details, input.stream, input.kind,
          input.priority, input.assigneeId, input.dueDate, at);
      return record("created task", input.assigneeId, taskId, "todo");
    }
    const prior = db().prepare("SELECT assignee_id AS assigneeId, revision, status FROM project_tasks WHERE id = ? AND project_id = ?")
      .get(input.taskId, projectId) as Pick<Task, "assigneeId" | "revision" | "status"> | undefined;
    if (!prior || (!canPlan && (prior.assigneeId !== current.id || input.changes))) throw unavailable();
    if (input.revision !== prior.revision) throw stale();
    if (input.status === "blocked" && !input.note) throw new WorkflowError("Describe the blocker and what you need to move forward.");
    const changes = input.changes;
    if (!changes && prior.status === input.status && !input.note)
      throw new WorkflowError("Change the status or add a progress note.");
    if (changes) {
      checkMember(domainId, changes.assigneeId);
      db().prepare(`UPDATE project_tasks SET title = ?, details = ?, assignee_id = ?, stream = ?, kind = ?, priority = ?,
        due_date = ? WHERE id = ?`).run(changes.title, changes.details, changes.assigneeId, changes.stream,
          changes.kind, changes.priority, changes.dueDate, input.taskId);
    }
    db().prepare("UPDATE project_tasks SET status = ?, updated_at = ?, revision = revision + 1 WHERE id = ?")
      .run(input.status, at, input.taskId);
    return record("updated task", changes?.assigneeId ?? prior.assigneeId, input.taskId, input.status, input.note);
  });
}
