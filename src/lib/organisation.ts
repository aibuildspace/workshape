import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor, Role } from "./accounts";
import { db, transaction } from "./db";
import { WorkflowError } from "./workflow";

type PersonRow = {
  id: string; name: string; email: string; role: Role; manager_id: string | null;
  job_title: string; department: string; profile_revision: number;
};
type DirectoryRow = {
  id: string; name: string; job_title: string; department: string; manager_id: string | null;
  is_manager: number; revision: number; archived_at: string | null;
};

const employeeListId = "employees";
const organisationChartId = "organisation-chart";

function unavailable() {
  return new WorkflowError("This record is unavailable or you do not have access.", 404);
}

function people(actor: Actor, includeArchived = false) {
  const rows = db().prepare(`SELECT id, name, email, role, manager_id, job_title, department, profile_revision
    FROM users ORDER BY name COLLATE NOCASE, id`).all() as PersonRow[];
  const accounts = rows.map((row) => ({
    id: row.id, name: row.name, role: row.role, managerId: row.manager_id,
    jobTitle: row.job_title, department: row.department, revision: row.profile_revision,
    kind: "account" as const, isManager: row.role === "manager", archived: false,
    ...(actor.role === "function_owner" ? { email: row.email } : {}),
  }));
  const directoryRows = db().prepare(`SELECT id, name, job_title, department, manager_id, is_manager,
    revision, archived_at FROM directory_people WHERE archived_at IS NULL OR ? = 1`)
    .all(Number(includeArchived && actor.role === "function_owner")) as DirectoryRow[];
  const directory = directoryRows.map((row) => ({ id: row.id, name: row.name,
    role: "directory_only" as const, managerId: row.manager_id, jobTitle: row.job_title,
    department: row.department, revision: row.revision, kind: "directory" as const,
    isManager: row.is_manager === 1, archived: Boolean(row.archived_at), email: undefined }));
  return [...accounts, ...directory].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
}

export function listObjects(_actor: Actor) {
  const rows = db().prepare("SELECT id, kind, name, description FROM objects ORDER BY name")
    .all() as { id: string; kind: string; name: string; description: string }[];
  return rows.filter((row) => row.kind === "employee_list").map((row) => ({ ...row, href: "/objects/employees" }));
}

export function listTools(_actor: Actor) {
  const rows = db().prepare(`SELECT t.id, t.kind, t.name, t.description, o.id AS object_id, o.name AS object_name
    FROM tools t JOIN tool_object_links link ON link.tool_id = t.id
    JOIN objects o ON o.id = link.object_id ORDER BY t.name`)
    .all() as { id: string; kind: string; name: string; description: string; object_id: string; object_name: string }[];
  return rows.filter((row) => row.kind === "organisation_chart" && row.object_id === employeeListId)
    .map((row) => ({ id: row.id, name: row.name, description: row.description,
      objectId: row.object_id, objectName: row.object_name, href: "/tools/organisation-chart" }));
}

export function employeeList(actor: Actor) {
  const object = db().prepare("SELECT id, name, description FROM objects WHERE id = ? AND kind = 'employee_list'")
    .get(employeeListId) as { id: string; name: string; description: string } | undefined;
  if (!object) throw unavailable();
  return { ...object, people: people(actor, true), canManage: actor.role === "function_owner" };
}

export function organisationChart(actor: Actor) {
  const tool = db().prepare(`SELECT t.id, t.name, t.description, o.id AS object_id, o.name AS object_name
    FROM tools t JOIN tool_object_links link ON link.tool_id = t.id
    JOIN objects o ON o.id = link.object_id
    WHERE t.id = ? AND t.kind = 'organisation_chart' AND o.kind = 'employee_list'`)
    .get(organisationChartId) as { id: string; name: string; description: string; object_id: string; object_name: string } | undefined;
  if (!tool) throw unavailable();
  return { id: tool.id, name: tool.name, description: tool.description,
    objectId: tool.object_id, objectName: tool.object_name, people: people(actor) };
}

const directoryInputSchema = z.object({
  name: z.string().trim().min(1).max(100), jobTitle: z.string().trim().max(100),
  department: z.string().trim().max(100), managerId: z.uuid().nullable(), isManager: z.boolean(),
});

function directoryManager(managerId: string | null, personId?: string) {
  if (!managerId) return;
  const account = db().prepare("SELECT role FROM users WHERE id = ?").get(managerId) as { role: Role } | undefined;
  if (account) {
    if (account.role !== "manager") throw new WorkflowError("Choose a manager account or an active directory manager.");
    return;
  }
  const directory = db().prepare("SELECT is_manager, archived_at FROM directory_people WHERE id = ?")
    .get(managerId) as { is_manager: number; archived_at: string | null } | undefined;
  if (!directory || directory.is_manager !== 1 || directory.archived_at)
    throw new WorkflowError("Choose a manager account or an active directory manager.");
  const seen = new Set(personId ? [personId] : []);
  let next: string | null = managerId;
  while (next) {
    if (seen.has(next)) throw new WorkflowError("That reporting line would create a cycle.");
    seen.add(next);
    const row = db().prepare("SELECT manager_id FROM directory_people WHERE id = ?")
      .get(next) as { manager_id: string | null } | undefined;
    next = row?.manager_id ?? null;
  }
}

function directorySnapshot(row: DirectoryRow) {
  return { name: row.name, jobTitle: row.job_title, department: row.department,
    managerId: row.manager_id, isManager: row.is_manager === 1, archived: Boolean(row.archived_at) };
}

function recordDirectoryEvent(personId: string, actorId: string, kind: "created" | "updated" | "archived" | "restored",
  previous: ReturnType<typeof directorySnapshot> | null, current: ReturnType<typeof directorySnapshot>) {
  db().prepare(`INSERT INTO directory_person_events
    (person_id, changed_by, kind, previous_record, current_record, changed_at) VALUES (?, ?, ?, ?, ?, ?)`)
    .run(personId, actorId, kind, previous && JSON.stringify(previous), JSON.stringify(current), new Date().toISOString());
}

export function createDirectoryPerson(actor: Actor, raw: z.input<typeof directoryInputSchema>) {
  if (actor.role !== "function_owner") throw new WorkflowError("Only the HR function owner can add directory records.", 403);
  const parsed = directoryInputSchema.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Enter a name, position, department, and valid reporting manager.");
  const input = parsed.data;
  return transaction(() => {
    directoryManager(input.managerId);
    const id = randomUUID();
    const at = new Date().toISOString();
    db().prepare(`INSERT INTO directory_people (id, name, job_title, department, manager_id, is_manager,
      revision, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`)
      .run(id, input.name, input.jobTitle, input.department, input.managerId, Number(input.isManager), actor.id, at, at);
    recordDirectoryEvent(id, actor.id, "created", null, { ...input, archived: false });
    return { id, revision: 1 };
  });
}

export function updateDirectoryPerson(actor: Actor, raw: z.input<typeof directoryInputSchema> &
  { personId: string; expectedRevision: number }) {
  if (actor.role !== "function_owner") throw new WorkflowError("Only the HR function owner can update directory records.", 403);
  const parsed = directoryInputSchema.extend({ personId: z.uuid(), expectedRevision: z.number().int().positive() }).safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Enter a name, position, department, and valid reporting manager.");
  const input = parsed.data;
  return transaction(() => {
    const current = db().prepare("SELECT * FROM directory_people WHERE id = ?").get(input.personId) as DirectoryRow | undefined;
    if (!current || current.archived_at) throw unavailable();
    if (current.revision !== input.expectedRevision)
      throw new WorkflowError("This person was updated by someone else. Reload before saving.", 409);
    directoryManager(input.managerId, input.personId);
    if (!input.isManager && current.is_manager === 1 && db().prepare(`SELECT 1 FROM directory_people
      WHERE manager_id = ? AND archived_at IS NULL LIMIT 1`).get(input.personId))
      throw new WorkflowError("Reassign direct reports before removing manager status.");
    const previous = directorySnapshot(current);
    const next = { name: input.name, jobTitle: input.jobTitle, department: input.department,
      managerId: input.managerId, isManager: input.isManager, archived: false };
    if (JSON.stringify(previous) === JSON.stringify(next)) return { changed: false, revision: current.revision };
    db().prepare(`UPDATE directory_people SET name = ?, job_title = ?, department = ?, manager_id = ?,
      is_manager = ?, revision = revision + 1, updated_at = ? WHERE id = ?`)
      .run(input.name, input.jobTitle, input.department, input.managerId, Number(input.isManager),
        new Date().toISOString(), input.personId);
    recordDirectoryEvent(input.personId, actor.id, "updated", previous, next);
    return { changed: true, revision: current.revision + 1 };
  });
}

export function setDirectoryPersonArchived(actor: Actor, personId: string, expectedRevision: number, archive: boolean) {
  if (actor.role !== "function_owner") throw new WorkflowError("Only the HR function owner can archive directory records.", 403);
  if (!z.uuid().safeParse(personId).success || !Number.isInteger(expectedRevision) || expectedRevision < 1)
    throw new WorkflowError("Choose a valid directory record.");
  return transaction(() => {
    const current = db().prepare("SELECT * FROM directory_people WHERE id = ?").get(personId) as DirectoryRow | undefined;
    if (!current) throw unavailable();
    if (current.revision !== expectedRevision)
      throw new WorkflowError("This person was updated by someone else. Reload before saving.", 409);
    if (Boolean(current.archived_at) === archive) return { changed: false, revision: current.revision };
    if (archive && db().prepare(`SELECT 1 FROM directory_people WHERE manager_id = ?
      AND archived_at IS NULL LIMIT 1`).get(personId))
      throw new WorkflowError("Reassign direct reports before archiving this person.");
    const previous = directorySnapshot(current);
    const managerId = !archive && current.manager_id && !directoryManagerAvailable(current.manager_id) ? null : current.manager_id;
    const at = new Date().toISOString();
    db().prepare(`UPDATE directory_people SET archived_at = ?, manager_id = ?, revision = revision + 1,
      updated_at = ? WHERE id = ?`).run(archive ? at : null, managerId, at, personId);
    recordDirectoryEvent(personId, actor.id, archive ? "archived" : "restored", previous,
      { ...previous, managerId, archived: archive });
    return { changed: true, revision: current.revision + 1 };
  });
}

function directoryManagerAvailable(managerId: string) {
  try { directoryManager(managerId); return true; } catch { return false; }
}

const employeeUpdateSchema = z.object({
  personId: z.uuid(), expectedRevision: z.number().int().positive(),
  jobTitle: z.string().trim().max(100), department: z.string().trim().max(100),
  managerId: z.uuid().nullable(),
});

export function updateEmployeeRecord(actor: Actor, raw: z.input<typeof employeeUpdateSchema>) {
  if (actor.role !== "function_owner") throw new WorkflowError("Only the HR function owner can update the employee list.", 403);
  const parsed = employeeUpdateSchema.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Enter a valid title, department, and reporting manager.");
  const input = parsed.data;
  return transaction(() => {
    const current = db().prepare(`SELECT id, role, manager_id, job_title, department, profile_revision
      FROM users WHERE id = ?`).get(input.personId) as Pick<PersonRow,
      "id" | "role" | "manager_id" | "job_title" | "department" | "profile_revision"> | undefined;
    if (!current) throw unavailable();
    if (current.profile_revision !== input.expectedRevision)
      throw new WorkflowError("This person was updated by someone else. Reload before saving.", 409);
    if (current.role === "function_owner" && input.managerId)
      throw new WorkflowError("The HR function owner must remain at the top of the chart.");
    if (current.role === "employee" && !input.managerId)
      throw new WorkflowError("Employees need a reporting manager to submit requests.");
    if (input.managerId) {
      const candidate = db().prepare("SELECT id, role FROM users WHERE id = ?")
        .get(input.managerId) as { id: string; role: Role } | undefined;
      if (!candidate || candidate.role !== "manager")
        throw new WorkflowError("Choose an existing manager account.");
      const seen = new Set([input.personId]);
      let next: string | null = input.managerId;
      while (next) {
        if (seen.has(next)) throw new WorkflowError("That reporting line would create a cycle.");
        seen.add(next);
        const row = db().prepare("SELECT manager_id FROM users WHERE id = ?").get(next) as { manager_id: string | null } | undefined;
        next = row?.manager_id ?? null;
      }
    }
    if (current.manager_id === input.managerId && current.job_title === input.jobTitle && current.department === input.department)
      return { changed: false, revision: current.profile_revision };
    db().prepare(`UPDATE users SET manager_id = ?, job_title = ?, department = ?, profile_revision = profile_revision + 1
      WHERE id = ?`).run(input.managerId, input.jobTitle, input.department, input.personId);
    db().prepare(`INSERT INTO employee_profile_events (user_id, changed_by, previous_manager_id, manager_id,
      previous_job_title, job_title, previous_department, department, changed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(input.personId, actor.id, current.manager_id, input.managerId, current.job_title, input.jobTitle,
        current.department, input.department, new Date().toISOString());
    return { changed: true, revision: current.profile_revision + 1 };
  });
}

export function employeeRecordHistory(actor: Actor, personId: string) {
  if (actor.role !== "function_owner") throw unavailable();
  const isAccount = Boolean(db().prepare("SELECT 1 FROM users WHERE id = ?").get(personId));
  if (!isAccount) {
    if (!db().prepare("SELECT 1 FROM directory_people WHERE id = ?").get(personId)) throw unavailable();
    const rows = db().prepare(`SELECT e.id, e.kind, e.previous_record AS previousRecord,
      e.current_record AS currentRecord, e.changed_at AS changedAt, u.name AS changedBy
      FROM directory_person_events e JOIN users u ON u.id = e.changed_by
      WHERE e.person_id = ? ORDER BY e.id DESC LIMIT 20`).all(personId) as {
        id: number; kind: string; previousRecord: string | null; currentRecord: string;
        changedAt: string; changedBy: string;
      }[];
    return rows.map((row) => {
      const previous = row.previousRecord ? JSON.parse(row.previousRecord) as ReturnType<typeof directorySnapshot> : null;
      const current = JSON.parse(row.currentRecord) as ReturnType<typeof directorySnapshot>;
      return { id: row.id, kind: row.kind, previousName: previous?.name ?? null, name: current.name,
        previousManagerId: previous?.managerId ?? null, managerId: current.managerId,
        previousJobTitle: previous?.jobTitle ?? "", jobTitle: current.jobTitle,
        previousDepartment: previous?.department ?? "", department: current.department,
        changedAt: row.changedAt, changedBy: row.changedBy };
    });
  }
  const rows = db().prepare(`SELECT e.id, e.previous_manager_id AS previousManagerId,
    e.manager_id AS managerId, e.previous_job_title AS previousJobTitle, e.job_title AS jobTitle,
    e.previous_department AS previousDepartment, e.department, e.changed_at AS changedAt,
    u.name AS changedBy FROM employee_profile_events e JOIN users u ON u.id = e.changed_by
    WHERE e.user_id = ? ORDER BY e.id DESC LIMIT 20`).all(personId) as {
      id: number; previousManagerId: string | null; managerId: string | null;
      previousJobTitle: string; jobTitle: string; previousDepartment: string; department: string;
      changedAt: string; changedBy: string;
    }[];
  return rows.map((row) => ({ ...row, kind: "updated", previousName: null, name: null }));
}
