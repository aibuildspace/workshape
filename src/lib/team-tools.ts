import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db, joinOrStartTransaction, transaction } from "./db";
import { filterDocumentList, teamViews, type DocumentList } from "./team-views";
import { registerToolIds, type RegisterToolId } from "./tool-adapters";
import { canManageDomain, canReadDomain, domainGrant, WorkflowError } from "./workflow";

import { libraryToolManifest } from "./tool-manifests";

type ToolId = keyof typeof teamViews;
const unavailable = () => new WorkflowError("This tool or record is unavailable or you do not have access.", 404);

export function teamToolScope(actor: Actor, domainId: string, toolId: ToolId, manage = false) {
  const domain = db().prepare("SELECT id, name FROM domains WHERE id = ?")
    .get(domainId) as { id: string; name: string } | undefined;
  if (!domain || !db().prepare("SELECT 1 FROM module_tools WHERE domain_id = ? AND tool_id = ?")
    .get(domainId, toolId)) throw unavailable();
  const grant = domainGrant(actor, domainId);
  if (!grant || (manage && grant.role !== "admin")) throw unavailable();
  return { ...domain, canManage: grant.role === "admin" };
}

function documentScope(actor: Actor, domainId: string, manage = false) {
  const installed = db().prepare(`SELECT tool_id FROM module_tools WHERE domain_id = ?
    AND tool_id IN ('document-review', 'document-registry') LIMIT 1`)
    .get(domainId) as { tool_id: "document-review" | "document-registry" } | undefined;
  if (!installed) throw unavailable();
  return teamToolScope(actor, domainId, installed.tool_id, manage);
}

export function workDate(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Australia/Sydney", year: "numeric",
    month: "2-digit", day: "2-digit" }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)!.value;
  return `${value("year")}-${value("month")}-${value("day")}`;
}

function reviewWindowEnd(today: string) {
  const date = new Date(`${today}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + 30);
  return date.toISOString().slice(0, 10);
}

export function teamToolCatalog(actor: Actor) {
  const ids = Object.keys(teamViews);
  const rows = db().prepare(`SELECT mt.domain_id AS domainId, d.name AS domainName, t.id, t.name, t.description,
    o.id AS objectId, o.name AS objectName, o.description AS objectDescription
    FROM module_tools mt JOIN domains d ON d.id = mt.domain_id
    JOIN tools t ON t.id = mt.tool_id JOIN tool_object_links link ON link.tool_id = t.id
    JOIN objects o ON o.id = link.object_id WHERE t.id IN (${ids.map(() => "?").join(", ")})
    ORDER BY d.name, t.name`).all(...ids) as { domainId: string; domainName: string; id: ToolId;
      name: string; description: string; objectId: string; objectName: string; objectDescription: string }[];
  return rows.filter((row) => canReadDomain(actor, row.domainId));
}

export function listTeamWork(actor: Actor) {
  const actions = db().prepare(`SELECT a.id, a.domain_id AS domainId, d.name AS domainName,
    a.title, a.due_date AS dueDate, a.updated_at AS updatedAt FROM team_actions a JOIN domains d ON d.id = a.domain_id
    JOIN module_tools mt ON mt.domain_id = a.domain_id AND mt.tool_id = 'action-tracker'
    WHERE a.assignee_id = ? AND a.status = 'open' ORDER BY a.due_date IS NULL, a.due_date, a.updated_at`)
    .all(actor.id) as { id: string; domainId: string; domainName: string; title: string; dueDate: string | null; updatedAt: string }[];
  const documents = db().prepare(`SELECT d.id, d.domain_id AS domainId, dept.name AS domainName,
    d.title, d.updated_at AS updatedAt, CASE WHEN EXISTS (SELECT 1 FROM module_tools reg WHERE reg.domain_id = d.domain_id
      AND reg.tool_id = 'document-registry') THEN 'registry' ELSE 'documents' END AS view
    FROM review_documents d JOIN domains dept ON dept.id = d.domain_id
    JOIN review_document_versions v ON v.document_id = d.id AND v.version = d.current_version
    WHERE v.status = 'pending' AND d.archived_at IS NULL AND EXISTS (SELECT 1 FROM module_tools mt
      WHERE mt.domain_id = d.domain_id AND mt.tool_id IN ('document-review', 'document-registry'))
    ORDER BY d.updated_at`).all() as { id: string; domainId: string;
      domainName: string; title: string; view: "registry" | "documents"; updatedAt: string }[];
  const today = workDate();
  const dueDocuments = db().prepare(`SELECT d.id, d.domain_id AS domainId, dept.name AS domainName,
    d.title, d.review_due_date AS reviewDueDate, v.status FROM review_documents d
    JOIN domains dept ON dept.id = d.domain_id
    JOIN review_document_versions v ON v.document_id = d.id AND v.version = d.current_version
    JOIN module_tools mt ON mt.domain_id = d.domain_id AND mt.tool_id = 'document-registry'
    WHERE d.owner_id = ? AND d.archived_at IS NULL AND d.review_due_date IS NOT NULL
      AND d.review_due_date <= ? AND v.status <> 'pending'
    ORDER BY d.review_due_date, d.title`).all(actor.id, reviewWindowEnd(today)) as {
      id: string; domainId: string; domainName: string; title: string;
      reviewDueDate: string; status: "approved" | "returned" }[];
  return { actions: actions.filter((item) => canReadDomain(actor, item.domainId))
    .map((item) => ({ ...item })),
  documents: documents.filter((item) => canManageDomain(actor, item.domainId)).map((item) => ({ ...item })),
  dueDocuments: dueDocuments.filter((item) => canReadDomain(actor, item.domainId))
    .map((item) => ({ ...item, overdue: item.reviewDueDate < today })) };
}

export const actionInput = z.object({ title: z.string().trim().min(2).max(160),
  details: z.string().trim().max(2000), assigneeId: z.uuid(), dueDate: z.iso.date().nullable() });
function eligibleAssignee(domainId: string, userId: string) {
  return Boolean(db().prepare(`SELECT 1 FROM users u WHERE u.id = ? AND
    (u.role = 'function_owner' OR EXISTS (SELECT 1 FROM domain_memberships m
      WHERE m.domain_id = ? AND m.user_id = u.id))`).get(userId, domainId));
}

export function actionAssignees(actor: Actor, domainId: string) {
  return teamAssignees(actor, domainId, "action-tracker");
}

export function teamAssignees(actor: Actor, domainId: string, tool: "action-tracker" | "project-management") {
  teamToolScope(actor, domainId, tool);
  return db().prepare(`SELECT u.id, u.name FROM users u WHERE u.role = 'function_owner' OR
    EXISTS (SELECT 1 FROM domain_memberships m WHERE m.domain_id = ? AND m.user_id = u.id)
    ORDER BY u.name`).all(domainId) as { id: string; name: string }[];
}

export function actionWorkspace(actor: Actor, domainId: string, actionId?: string) {
  const domain = teamToolScope(actor, domainId, "action-tracker");
  const people = actionId !== undefined && !domain.canManage ? [] : actionAssignees(actor, domainId);
  const rows = db().prepare(`SELECT a.id, a.title, a.details, a.assignee_id AS assigneeId, u.name AS assigneeName,
    a.due_date AS dueDate, a.status, a.revision, a.created_at AS createdAt, a.updated_at AS updatedAt
    FROM team_actions a JOIN users u ON u.id = a.assignee_id WHERE a.domain_id = ? AND (? IS NULL OR a.id = ?)
    ORDER BY CASE a.status WHEN 'open' THEN 0 ELSE 1 END, a.due_date IS NULL, a.due_date, a.updated_at DESC`)
    .all(domainId, actionId ?? null, actionId ?? null) as { id: string; title: string; details: string; assigneeId: string; assigneeName: string;
      dueDate: string | null; status: "open" | "done"; revision: number; createdAt: string; updatedAt: string }[];
  if (actionId !== undefined && !rows.length) throw unavailable();
  const events = db().prepare(`SELECT e.action_id AS actionId, e.kind, e.note, e.created_at AS createdAt,
    u.name AS actorName, assignee.name AS assigneeName FROM team_action_events e
    JOIN team_actions a ON a.id = e.action_id JOIN users u ON u.id = e.actor_id
    LEFT JOIN users assignee ON assignee.id = e.assignee_id WHERE a.domain_id = ? AND (? IS NULL OR a.id = ?) ORDER BY e.id`)
    .all(domainId, actionId ?? null, actionId ?? null) as { actionId: string; kind: string; note: string; createdAt: string;
      actorName: string; assigneeName: string | null }[];
  return { domain, people, today: workDate(), actions: rows.map((row) => ({
    ...row, isMine: row.assigneeId === actor.id, canComplete: domain.canManage || row.assigneeId === actor.id,
    events: events.filter((event) => event.actionId === row.id) })) };
}

export function createTeamAction(actor: Actor, domainId: string, raw: unknown) {
  teamToolScope(actor, domainId, "action-tracker");
  const parsed = actionInput.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Enter a title, department assignee, and valid due date.");
  return joinOrStartTransaction(() => {
    if (!eligibleAssignee(domainId, parsed.data.assigneeId)) throw new WorkflowError("Choose a member of this department.");
    const id = randomUUID();
    const at = new Date().toISOString();
    db().prepare(`INSERT INTO team_actions
      (id, domain_id, title, details, assignee_id, due_date, status, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`).run(id, domainId, parsed.data.title,
        parsed.data.details, parsed.data.assigneeId, parsed.data.dueDate, actor.id, at, at);
    db().prepare(`INSERT INTO team_action_events (action_id, actor_id, kind, note, assignee_id, created_at)
      VALUES (?, ?, 'created', '', ?, ?)`).run(id, actor.id, parsed.data.assigneeId, at);
    return { id };
  });
}

export function changeTeamAction(actor: Actor, domainId: string, raw: unknown) {
  const domain = teamToolScope(actor, domainId, "action-tracker");
  const parsed = z.object({ id: z.uuid(), expectedRevision: z.number().int().positive(),
    operation: z.enum(["complete", "reopen", "assign"]), note: z.string().trim().max(2000),
    assigneeId: z.uuid().nullable() }).safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose an action and enter a valid update.");
  const input = parsed.data;
  return transaction(() => {
    const current = db().prepare("SELECT status, revision, assignee_id FROM team_actions WHERE id = ? AND domain_id = ?")
      .get(input.id, domainId) as { status: "open" | "done"; revision: number; assignee_id: string } | undefined;
    if (!current) throw unavailable();
    if (current.revision !== input.expectedRevision) throw new WorkflowError("This action changed. Reload before updating it.", 409);
    if (input.operation === "complete") {
      if (current.status !== "open") throw new WorkflowError("This action is already complete.", 409);
      if (!domain.canManage && current.assignee_id !== actor.id) throw unavailable();
      if (input.note.length < 5) throw new WorkflowError("Explain what was completed in at least 5 characters.");
    } else {
      if (!domain.canManage) throw unavailable();
      if (input.operation === "reopen" && current.status !== "done") throw new WorkflowError("This action is already open.", 409);
      if (input.operation === "assign" && (current.status !== "open" || !input.assigneeId ||
        !eligibleAssignee(domainId, input.assigneeId))) throw new WorkflowError("Choose a current department member for an open action.");
    }
    const assigneeId = input.operation === "assign" ? input.assigneeId! : current.assignee_id;
    const status = input.operation === "complete" ? "done" : "open";
    const at = new Date().toISOString();
    db().prepare(`UPDATE team_actions SET assignee_id = ?, status = ?, revision = revision + 1,
      updated_at = ? WHERE id = ? AND revision = ?`).run(assigneeId, status, at, input.id, current.revision);
    db().prepare(`INSERT INTO team_action_events (action_id, actor_id, kind, note, assignee_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(input.id, actor.id,
        input.operation === "assign" ? "assigned" : input.operation === "complete" ? "completed" : "reopened",
        input.note, assigneeId, at);
    return { revision: current.revision + 1 };
  });
}

export const registerEntrySchema = z.object({
  title: z.string().trim().min(2).max(160), details: z.string().trim().max(2000),
  person: z.string().trim().max(120), date: z.iso.date().nullable(),
}).strict();
export type RegisterEntry = z.infer<typeof registerEntrySchema>;
type EntryStatus = "active" | "closed";

export function registerScope(actor: Actor, domainId: string, toolId: RegisterToolId, manage = false) {
  if (!z.uuid().safeParse(domainId).success || !registerToolIds.includes(toolId)) throw unavailable();
  return teamToolScope(actor, domainId, toolId, manage);
}

export function registerWorkspace(actor: Actor, domainId: string, toolId: RegisterToolId) {
  const domain = registerScope(actor, domainId, toolId);
  const rows = db().prepare(`SELECT e.id, e.title, e.details, e.person, e.entry_date AS date, e.status, e.revision,
    u.name AS createdBy, e.created_at AS createdAt FROM team_entries e JOIN users u ON u.id = e.created_by
    WHERE e.domain_id = ? AND e.tool_id = ? ORDER BY e.created_at DESC, e.rowid DESC`).all(domainId, toolId) as
    (RegisterEntry & { id: string; status: EntryStatus; revision: number; createdBy: string; createdAt: string })[];
  const events = db().prepare(`SELECT ev.entry_id AS entryId, ev.status, ev.reason, ev.next_review_date AS nextReviewDate,
    u.name AS actorName, ev.created_at AS createdAt
    FROM team_entry_events ev JOIN team_entries e ON e.id = ev.entry_id JOIN users u ON u.id = ev.actor_id
    WHERE e.domain_id = ? AND e.tool_id = ? ORDER BY ev.id`).all(domainId, toolId) as
    { entryId: string; status: EntryStatus; reason: string; nextReviewDate: string | null; actorName: string; createdAt: string }[];
  const byEntry = new Map<string, typeof events>();
  for (const event of events) {
    const history = byEntry.get(event.entryId) ?? [];
    history.push({ ...event });
    byEntry.set(event.entryId, history);
  }
  return { domain, toolId, today: workDate(), entries: rows.map((row) => {
    const history = byEntry.get(row.id) ?? [];
    const date = history.findLast((event) => event.nextReviewDate)?.nextReviewDate ?? row.date;
    return { ...row, date, originalDate: row.date, events: history };
  }) };
}

export function createRegisterEntry(actor: Actor, domainId: string, toolId: RegisterToolId, raw: unknown) {
  registerScope(actor, domainId, toolId);
  const parsed = registerEntrySchema.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Enter a title of 2 to 160 characters and check the other fields.");
  const { title, details, person, date } = parsed.data;
  const id = randomUUID();
  db().prepare(`INSERT INTO team_entries (id, domain_id, tool_id, title, details, person, entry_date, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, domainId, toolId, title, details, person, date, actor.id, new Date().toISOString());
  return { id };
}

export function updateRegisterEntry(actor: Actor, domainId: string, toolId: RegisterToolId, raw: unknown) {
  registerScope(actor, domainId, toolId, true);
  const parsed = z.object({ id: z.uuid(), expectedRevision: z.number().int().positive(),
    status: z.enum(["active", "closed"]), reason: z.string().trim().min(5).max(1000),
    nextReviewDate: z.iso.date().optional() }).strict().safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the date and give a reason of 5 to 1,000 characters.");
  const { id, expectedRevision, status, reason, nextReviewDate } = parsed.data;
  if (nextReviewDate && (toolId !== "risk-register" || status !== "active" || nextReviewDate <= workDate()))
    throw new WorkflowError("Choose a future review date for an open risk.");
  return transaction(() => {
    const current = db().prepare("SELECT revision, status FROM team_entries WHERE domain_id = ? AND tool_id = ? AND id = ?")
      .get(domainId, toolId, id);
    if (!current) throw unavailable();
    if (current.revision !== expectedRevision || (nextReviewDate ? current.status !== "active" : current.status === status))
      throw new WorkflowError("This entry changed. Reload to review the latest status.", 409);
    db().prepare("UPDATE team_entries SET status = ?, revision = revision + 1 WHERE id = ?").run(status, id);
    db().prepare(`INSERT INTO team_entry_events (entry_id, actor_id, status, reason, created_at, next_review_date)
      VALUES (?, ?, ?, ?, ?, ?)`).run(id, actor.id, status, reason, new Date().toISOString(), nextReviewDate ?? null);
  });
}

function documentSummaries(domainId: string) {
  return db().prepare(`SELECT d.id, d.title, d.current_version AS currentVersion,
    d.reference_code AS referenceCode, d.category, d.owner_id AS ownerId, owner.name AS ownerName,
    d.review_due_date AS reviewDueDate, d.description, d.metadata_revision AS metadataRevision,
    d.archived_at AS archivedAt, v.status, v.filename, d.updated_at AS updatedAt FROM review_documents d
    JOIN review_document_versions v ON v.document_id = d.id AND v.version = d.current_version
    LEFT JOIN users owner ON owner.id = d.owner_id
    WHERE d.domain_id = ? ORDER BY d.archived_at IS NOT NULL, d.updated_at DESC`).all(domainId) as { id: string; title: string;
      currentVersion: number; status: "pending" | "approved" | "returned"; filename: string; updatedAt: string;
      referenceCode: string; category: string; ownerId: string | null; ownerName: string | null;
      reviewDueDate: string | null; description: string; metadataRevision: number; archivedAt: string | null }[];
}

export function documentWorkspace(actor: Actor, domainId: string, selectedId?: string, list?: DocumentList) {
  const domain = documentScope(actor, domainId);
  const today = workDate();
  const dueSoonThrough = reviewWindowEnd(today);
  const documents = documentSummaries(domainId);
  const owners = db().prepare(`SELECT u.id, u.name FROM users u WHERE u.role = 'function_owner' OR
    EXISTS (SELECT 1 FROM domain_memberships m WHERE m.domain_id = ? AND m.user_id = u.id)
    ORDER BY u.name`).all(domainId) as { id: string; name: string }[];
  const explicit = selectedId ? documents.find((item) => item.id === selectedId) : undefined;
  if (selectedId && !explicit) throw unavailable();
  const listOptions = list && { ...list, filter: list.filter ?? (explicit?.archivedAt ? "archived" as const : "active" as const) };
  const visible = listOptions ? filterDocumentList(documents, listOptions, today, dueSoonThrough) : documents;
  const chosen = explicit ?? (listOptions ? undefined : visible[0]);
  const workspace = { domain, documents: visible, documentCount: documents.length, owners, today, dueSoonThrough, listOptions };
  if (!chosen) return { ...workspace, selected: null };
  const record = db().prepare("SELECT created_by FROM review_documents WHERE id = ? AND domain_id = ?")
    .get(chosen.id, domainId) as { created_by: string };
  const versions = db().prepare(`SELECT v.version, v.filename,
    CASE WHEN v.version >= ? THEN v.extracted_text ELSE '' END AS text, v.status,
    v.uploaded_at AS uploadedAt, uploader.name AS uploadedBy, v.reviewed_at AS reviewedAt,
    reviewer.name AS reviewedBy, v.review_note AS reviewNote FROM review_document_versions v
    JOIN users uploader ON uploader.id = v.uploaded_by LEFT JOIN users reviewer ON reviewer.id = v.reviewed_by
    WHERE v.document_id = ? ORDER BY v.version DESC`).all(chosen.currentVersion - 1, chosen.id) as { version: number; filename: string;
      text: string; status: string; uploadedAt: string; uploadedBy: string; reviewedAt: string | null;
      reviewedBy: string | null; reviewNote: string }[];
  const comments = db().prepare(`SELECT c.version, c.text, c.created_at AS createdAt, u.name AS author
    FROM review_document_comments c JOIN users u ON u.id = c.actor_id
    WHERE c.document_id = ? ORDER BY c.id`).all(chosen.id) as { version: number; text: string;
      createdAt: string; author: string }[];
  const events = db().prepare(`SELECT e.kind, e.created_at AS createdAt, u.name AS actorName
    FROM review_document_events e JOIN users u ON u.id = e.actor_id WHERE e.document_id = ? ORDER BY e.id DESC`)
    .all(chosen.id) as { kind: string; createdAt: string; actorName: string }[];
  const checks = db().prepare(`SELECT c.created_at AS createdAt, c.note, c.version,
    c.previous_review_due_date AS previousReviewDueDate, c.next_review_due_date AS nextReviewDueDate,
    u.name AS actorName FROM review_document_checks c JOIN users u ON u.id = c.actor_id
    WHERE c.document_id = ? ORDER BY c.id DESC`).all(chosen.id) as { createdAt: string; note: string;
      version: number; previousReviewDueDate: string; nextReviewDueDate: string; actorName: string }[];
  return { ...workspace, selected: { ...chosen,
    canDraftArticle: domain.canManage && chosen.status === "approved" && !chosen.archivedAt &&
      Boolean(db().prepare("SELECT 1 FROM module_tools WHERE domain_id = ? AND tool_id = 'knowledge-base'").get(domainId)),
    canUploadVersion: domain.canManage || record.created_by === actor.id || chosen.ownerId === actor.id,
    canEditMetadata: domain.canManage || record.created_by === actor.id,
    canConfirmCurrent: (domain.canManage || chosen.ownerId === actor.id) && chosen.status === "approved" &&
      !chosen.archivedAt && Boolean(chosen.reviewDueDate),
    events: events.map((item) => ({ ...item })),
    checks: checks.map((item) => ({ ...item })),
    versions: versions.map((version) => ({ ...version, comments: comments.filter((item) => item.version === version.version) })) } };
}

const registryMetadata = z.object({ title: z.string().trim().min(2).max(160),
  referenceCode: z.string().trim().max(60).default(""), category: z.string().trim().max(80).default(""),
  ownerId: z.uuid().nullable().default(null), reviewDueDate: z.iso.date().nullable().default(null),
  description: z.string().trim().max(500).default("") });
type RegistryMetadata = z.infer<typeof registryMetadata>;

function metadataSnapshot(row: RegistryMetadata & { archivedAt: string | null }) {
  return { title: row.title, referenceCode: row.referenceCode, category: row.category,
    ownerId: row.ownerId, reviewDueDate: row.reviewDueDate, description: row.description,
    archivedAt: row.archivedAt };
}

export function addDocumentVersion(actor: Actor, domainId: string, raw: { documentId: string | null;
  expectedVersion: number | null; title: string; filename: string; mediaType: string; text: string; bytes: Buffer;
  referenceCode?: string; category?: string; ownerId?: string | null; reviewDueDate?: string | null;
  description?: string }) {
  const domain = documentScope(actor, domainId);
  const parsed = z.object({ documentId: z.uuid().nullable(), expectedVersion: z.number().int().positive().nullable(),
    title: z.string().trim().min(2).max(160), filename: z.string().trim().min(1).max(180),
    mediaType: z.string().min(1).max(120), text: z.string().min(1).max(60_000) }).safeParse(raw);
  const metadata = registryMetadata.safeParse(raw);
  if (!parsed.success || !raw.bytes.length || raw.bytes.length > libraryToolManifest("document-review").imports.document.max_bytes)
    throw new WorkflowError("Choose a nonempty file under 5 MB and enter a title.");
  if (!metadata.success) throw new WorkflowError("Check the document reference, category, owner, and review date.");
  return transaction(() => {
    const at = new Date().toISOString();
    let id = parsed.data.documentId;
    let version = 1;
    if (id) {
      const current = db().prepare(`SELECT d.current_version, d.created_by, d.owner_id, d.archived_at, v.status FROM review_documents d
        JOIN review_document_versions v ON v.document_id = d.id AND v.version = d.current_version
        WHERE d.id = ? AND d.domain_id = ?`).get(id, domainId) as { current_version: number;
          created_by: string; owner_id: string | null; archived_at: string | null; status: string } | undefined;
      if (!current) throw unavailable();
      if (!domain.canManage && current.created_by !== actor.id && current.owner_id !== actor.id) throw unavailable();
      if (current.archived_at) throw new WorkflowError("Restore this document before adding a version.", 409);
      if (current.current_version !== parsed.data.expectedVersion) throw new WorkflowError("This document changed. Reload before uploading.", 409);
      if (current.status === "pending") throw new WorkflowError("Review the current version before adding another.", 409);
      version = current.current_version + 1;
      db().prepare("UPDATE review_documents SET current_version = ?, updated_at = ? WHERE id = ?")
        .run(version, at, id);
    } else {
      if (parsed.data.expectedVersion !== null) throw new WorkflowError("Start a new document without a version number.");
      if (metadata.data.ownerId && !eligibleAssignee(domainId, metadata.data.ownerId))
        throw new WorkflowError("Choose a current department member as owner.");
      if (metadata.data.referenceCode && db().prepare(`SELECT 1 FROM review_documents
        WHERE domain_id = ? AND reference_code = ? COLLATE NOCASE`).get(domainId, metadata.data.referenceCode))
        throw new WorkflowError("That document reference is already used in this department.", 409);
      id = randomUUID();
      db().prepare(`INSERT INTO review_documents
        (id, domain_id, title, current_version, created_by, created_at, updated_at,
        reference_code, category, owner_id, review_due_date, description)
        VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, domainId, parsed.data.title, actor.id, at, at,
          metadata.data.referenceCode, metadata.data.category, metadata.data.ownerId,
          metadata.data.reviewDueDate, metadata.data.description);
    }
    db().prepare(`INSERT INTO review_document_versions
      (document_id, version, filename, media_type, bytes, extracted_text, status, uploaded_by, uploaded_at)
      VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?)`).run(id, version, parsed.data.filename,
        parsed.data.mediaType, raw.bytes, parsed.data.text, actor.id, at);
    return { id, version };
  });
}

export function updateDocumentMetadata(actor: Actor, domainId: string, raw: unknown) {
  const domain = documentScope(actor, domainId);
  const parsed = registryMetadata.extend({ documentId: z.uuid(), expectedRevision: z.number().int().positive() })
    .safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the title, reference, category, owner, and review date.");
  const input = parsed.data;
  return transaction(() => {
    const current = db().prepare(`SELECT title, reference_code AS referenceCode, category,
      owner_id AS ownerId, review_due_date AS reviewDueDate, description,
      archived_at AS archivedAt, metadata_revision AS metadataRevision, created_by AS createdBy
      FROM review_documents WHERE id = ? AND domain_id = ?`).get(input.documentId, domainId) as
      (RegistryMetadata & { archivedAt: string | null; metadataRevision: number; createdBy: string }) | undefined;
    if (!current || !domain.canManage && current.createdBy !== actor.id) throw unavailable();
    if (current.metadataRevision !== input.expectedRevision)
      throw new WorkflowError("This document changed. Reload before saving details.", 409);
    if (current.archivedAt) throw new WorkflowError("Restore this document before editing its details.", 409);
    if (input.ownerId && !eligibleAssignee(domainId, input.ownerId))
      throw new WorkflowError("Choose a current department member as owner.");
    if (input.referenceCode && db().prepare(`SELECT 1 FROM review_documents WHERE domain_id = ?
      AND reference_code = ? COLLATE NOCASE AND id <> ?`).get(domainId, input.referenceCode, input.documentId))
      throw new WorkflowError("That document reference is already used in this department.", 409);
    const previous = metadataSnapshot(current);
    const next = metadataSnapshot({ ...input, archivedAt: null });
    if (JSON.stringify(previous) === JSON.stringify(next)) return { changed: false, revision: current.metadataRevision };
    const at = new Date().toISOString();
    db().prepare(`UPDATE review_documents SET title = ?, reference_code = ?, category = ?, owner_id = ?,
      review_due_date = ?, description = ?, metadata_revision = metadata_revision + 1,
      updated_at = ? WHERE id = ? AND metadata_revision = ?`).run(input.title, input.referenceCode,
        input.category, input.ownerId, input.reviewDueDate, input.description, at,
        input.documentId, current.metadataRevision);
    db().prepare(`INSERT INTO review_document_events
      (document_id, actor_id, kind, previous_record, current_record, created_at)
      VALUES (?, ?, 'updated', ?, ?, ?)`).run(input.documentId, actor.id,
        JSON.stringify(previous), JSON.stringify(next), at);
    return { changed: true, revision: current.metadataRevision + 1 };
  });
}

export function setDocumentArchived(actor: Actor, domainId: string, raw: unknown) {
  documentScope(actor, domainId, true);
  const parsed = z.object({ documentId: z.uuid(), expectedRevision: z.number().int().positive(),
    archive: z.boolean() }).safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose a valid document.");
  const input = parsed.data;
  return transaction(() => {
    const current = db().prepare(`SELECT d.title, d.reference_code AS referenceCode, d.category,
      d.owner_id AS ownerId, d.review_due_date AS reviewDueDate, d.description,
      d.archived_at AS archivedAt, d.metadata_revision AS metadataRevision, v.status
      FROM review_documents d JOIN review_document_versions v ON v.document_id = d.id
        AND v.version = d.current_version WHERE d.id = ? AND d.domain_id = ?`)
      .get(input.documentId, domainId) as (RegistryMetadata & { archivedAt: string | null;
        metadataRevision: number; status: string }) | undefined;
    if (!current) throw unavailable();
    if (current.metadataRevision !== input.expectedRevision)
      throw new WorkflowError("This document changed. Reload before changing its status.", 409);
    if (Boolean(current.archivedAt) === input.archive) return { changed: false, revision: current.metadataRevision };
    if (input.archive && current.status === "pending")
      throw new WorkflowError("Review or return the pending version before archiving.", 409);
    const at = new Date().toISOString();
    const next = { ...metadataSnapshot(current), archivedAt: input.archive ? at : null };
    db().prepare(`UPDATE review_documents SET archived_at = ?, metadata_revision = metadata_revision + 1,
      updated_at = ? WHERE id = ? AND metadata_revision = ?`)
      .run(next.archivedAt, at, input.documentId, current.metadataRevision);
    db().prepare(`INSERT INTO review_document_events
      (document_id, actor_id, kind, previous_record, current_record, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(input.documentId, actor.id,
        input.archive ? "archived" : "restored", JSON.stringify(metadataSnapshot(current)), JSON.stringify(next), at);
    return { changed: true, revision: current.metadataRevision + 1 };
  });
}

export function documentRegistryRows(actor: Actor, domainId: string, list?: DocumentList) {
  teamToolScope(actor, domainId, "document-registry");
  const rows = documentSummaries(domainId);
  const today = workDate();
  const filtered = list ? filterDocumentList(rows, list, today, reviewWindowEnd(today)) : rows;
  return filtered.map(({ id, referenceCode, title, category, ownerName, reviewDueDate, archivedAt, currentVersion, status, updatedAt }) => ({
    id, referenceCode, title, category, ownerName, reviewDueDate, archivedAt, currentVersion, status, updatedAt,
  }));
}

export function canSuggestRegistryDetails(actor: Actor, domainId: string) {
  teamToolScope(actor, domainId, "document-registry");
}

export function confirmDocumentCurrent(actor: Actor, domainId: string, raw: unknown) {
  const domain = documentScope(actor, domainId);
  const parsed = z.object({ documentId: z.uuid(), expectedRevision: z.number().int().positive(),
    expectedVersion: z.number().int().positive(), nextReviewDueDate: z.iso.date(),
    note: z.string().trim().min(5).max(1000) }).safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Explain the review and choose a valid next review date.");
  const input = parsed.data;
  if (input.nextReviewDueDate <= workDate())
    throw new WorkflowError("Choose a next review date after today.");
  return transaction(() => {
    const current = db().prepare(`SELECT d.owner_id, d.review_due_date, d.metadata_revision,
      d.current_version, d.archived_at, v.status FROM review_documents d
      JOIN review_document_versions v ON v.document_id = d.id AND v.version = d.current_version
      WHERE d.id = ? AND d.domain_id = ?`).get(input.documentId, domainId) as {
        owner_id: string | null; review_due_date: string | null; metadata_revision: number;
        current_version: number; archived_at: string | null; status: string } | undefined;
    if (!current || !domain.canManage && current.owner_id !== actor.id) throw unavailable();
    if (current.metadata_revision !== input.expectedRevision || current.current_version !== input.expectedVersion)
      throw new WorkflowError("This document changed. Reload before confirming its review.", 409);
    if (current.archived_at || current.status !== "approved" || !current.review_due_date)
      throw new WorkflowError("Approve the current version and set a review date before confirming it.", 409);
    const at = new Date().toISOString();
    db().prepare(`UPDATE review_documents SET review_due_date = ?, metadata_revision = metadata_revision + 1,
      updated_at = ? WHERE id = ? AND metadata_revision = ?`).run(input.nextReviewDueDate, at,
        input.documentId, current.metadata_revision);
    db().prepare(`INSERT INTO review_document_checks
      (document_id, actor_id, version, note, previous_review_due_date, next_review_due_date, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(input.documentId, actor.id, current.current_version,
        input.note, current.review_due_date, input.nextReviewDueDate, at);
    return { revision: current.metadata_revision + 1 };
  });
}

export function reviewDocumentVersion(actor: Actor, domainId: string, raw: unknown) {
  documentScope(actor, domainId, true);
  const parsed = z.object({ documentId: z.uuid(), version: z.number().int().positive(),
    decision: z.enum(["approved", "returned"]), note: z.string().trim().max(1000) }).safeParse(raw);
  if (!parsed.success || parsed.data.decision === "returned" && parsed.data.note.length < 5)
    throw new WorkflowError("Choose a decision and explain returned work in at least 5 characters.");
  return transaction(() => {
    const current = db().prepare("SELECT current_version, archived_at FROM review_documents WHERE id = ? AND domain_id = ?")
      .get(parsed.data.documentId, domainId) as { current_version: number; archived_at: string | null } | undefined;
    if (!current || current.current_version !== parsed.data.version) throw new WorkflowError("This version is no longer current.", 409);
    if (current.archived_at) throw new WorkflowError("Restore this document before reviewing it.", 409);
    const result = db().prepare(`UPDATE review_document_versions SET status = ?, reviewed_by = ?,
      reviewed_at = ?, review_note = ? WHERE document_id = ? AND version = ? AND status = 'pending'`)
      .run(parsed.data.decision, actor.id, new Date().toISOString(), parsed.data.note,
        parsed.data.documentId, parsed.data.version);
    if (!result.changes) throw new WorkflowError("This version was already reviewed.", 409);
    return { decision: parsed.data.decision };
  });
}

export function addDocumentComment(actor: Actor, domainId: string, raw: unknown) {
  documentScope(actor, domainId);
  const parsed = z.object({ documentId: z.uuid(), version: z.number().int().positive(),
    text: z.string().trim().min(2).max(2000) }).safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Write a comment of 2 to 2,000 characters.");
  const exists = db().prepare(`SELECT 1 FROM review_document_versions v JOIN review_documents d ON d.id = v.document_id
    WHERE v.document_id = ? AND v.version = ? AND d.domain_id = ? AND d.archived_at IS NULL`)
    .get(parsed.data.documentId, parsed.data.version, domainId);
  if (!exists) throw unavailable();
  db().prepare(`INSERT INTO review_document_comments (document_id, version, actor_id, text, created_at)
    VALUES (?, ?, ?, ?, ?)`).run(parsed.data.documentId, parsed.data.version, actor.id,
      parsed.data.text, new Date().toISOString());
}

export function documentSkillSource(actor: Actor, input: { domainId: string; documentId: string; version: number;
  toolId: "document-review" | "document-registry" }, comparePrevious: boolean) {
  if (input.toolId !== "document-review" && input.toolId !== "document-registry") throw unavailable();
  teamToolScope(actor, input.domainId, input.toolId);
  const rows = db().prepare(`SELECT v.extracted_text AS text FROM review_documents d
    JOIN review_document_versions v ON v.document_id = d.id
    WHERE d.domain_id = ? AND d.id = ? AND d.current_version = ? AND d.archived_at IS NULL
      AND v.version BETWEEN ? AND d.current_version ORDER BY v.version DESC`)
    .all(input.domainId, input.documentId, input.version, input.version - Number(comparePrevious)) as { text: string }[];
  if (rows.length !== (comparePrevious ? 2 : 1)) throw unavailable();
  return { A: rows[0].text, B: rows[1]?.text };
}

export function documentFile(actor: Actor, domainId: string, documentId: string, version: number) {
  documentScope(actor, domainId);
  const row = db().prepare(`SELECT v.filename, v.media_type AS mediaType, v.bytes FROM review_document_versions v
    JOIN review_documents d ON d.id = v.document_id WHERE d.domain_id = ? AND d.id = ? AND v.version = ?`)
    .get(domainId, documentId, version) as { filename: string; mediaType: string; bytes: Uint8Array } | undefined;
  if (!row) throw unavailable();
  return { ...row, bytes: Buffer.from(row.bytes) };
}
