import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { candidateDetailsSchema, defaultRecruitmentDesign, recruitmentRoleSchema, recruitmentStages, recruitmentStageRequiresReview,
  validRecruitmentDesign, type CandidateDetails, type RecruitmentDesign, type RecruitmentRole } from "./recruitment-fields";
import { accountById } from "./accounts";
import { recruitmentAccessRole } from "./tool-roles";
import { parseRecruitmentCsv } from "./recruitment-csv";
import { extractDocument } from "./document-input";
import { recruitmentToolManifest } from "./tool-manifests";
import { WorkflowError } from "./workflow";

const unavailable = () => new WorkflowError("This recruitment workspace or record is unavailable.", 404);
const changed = () => new WorkflowError("This record changed. Reload the latest version before saving.", 409);
export function canUseRecruitment(actor: Actor, domainId: string) {
  return Boolean(recruitmentAccessRole(actor, domainId));
}
export function requireRecruitmentAccess(actor: Actor, domainId: string) {
  const department = db().prepare(`SELECT d.id, d.name FROM domains d JOIN module_tools t ON t.domain_id = d.id
    WHERE d.id = ? AND t.tool_id = 'recruitment'`).get(domainId) as { id: string; name: string } | undefined;
  const accessRole = recruitmentAccessRole(actor, domainId);
  if (!department || !accessRole) throw unavailable();
  return { ...department, accessRole, canRecruit: accessRole !== "hiring_manager", canAdmin: accessRole === "administrator" };
}
export function requireRecruiter(actor: Actor, domainId: string) {
  const department = requireRecruitmentAccess(actor, domainId);
  if (!department.canRecruit) throw unavailable();
  return department;
}
export function recruitmentDepartments(actor: Actor) {
  return (db().prepare(`SELECT d.id, d.name FROM domains d JOIN module_tools t ON t.domain_id = d.id
    WHERE t.tool_id = 'recruitment' ORDER BY d.name`).all() as { id: string; name: string }[])
    .filter(({ id }) => canUseRecruitment(actor, id));
}
type RoleRow = { id: string; draft: string; revision: number; publishedVersion: number | null; accepting: number; hiringManagerId: string | null; hiringManagerName: string | null };
const roleSelect = `SELECT id, draft_json AS draft, revision, published_version AS publishedVersion, accepting,
  hiring_manager_id AS hiringManagerId, (SELECT name FROM users WHERE users.id = hiring_manager_id) AS hiringManagerName
  FROM recruitment_roles`;
export function recruitmentRole(actor: Actor, domainId: string, id: string) {
  const access = requireRecruitmentAccess(actor, domainId);
  const row = db().prepare(roleSelect + " WHERE domain_id = ? AND id = ?").get(domainId, id) as RoleRow | undefined;
  if (!row) throw unavailable();
  if (!access.canRecruit && row.hiringManagerId !== actor.id && !db().prepare(`SELECT 1 FROM recruitment_candidates
    WHERE role_id = ? AND domain_id = ? AND reviewer_id = ? AND review_status <> 'none'`).get(id, domainId, actor.id)) throw unavailable();
  return { ...row, draft: recruitmentRoleSchema.parse(JSON.parse(row.draft)) };
}
export function recruitmentDesign(actor: Actor, domainId: string) {
  const domain = requireRecruiter(actor, domainId);
  return readRecruitmentDesign(domainId, domain.name);
}
function readRecruitmentDesign(domainId: string, name: string) {
  const row = db().prepare(`SELECT draft_json AS draft, revision, published_json AS published,
    published_revision AS publishedRevision FROM recruitment_designs WHERE domain_id = ?`).get(domainId) as
    { draft: string; revision: number; published: string | null; publishedRevision: number | null } | undefined;
  return { draft: row ? validRecruitmentDesign(JSON.parse(row.draft))! : defaultRecruitmentDesign(name),
    revision: row?.revision ?? 0, publishedRevision: row?.publishedRevision ?? null };
}
export function saveRecruitmentDesign(actor: Actor, domainId: string, raw: unknown) {
  const input = z.object({ revision: z.number().int().nonnegative(), design: z.unknown(), publish: z.boolean() }).strict().safeParse(raw);
  const design = input.success && validRecruitmentDesign(input.data.design);
  if (!input.success || !design) throw new WorkflowError("Review the page name, appearance, and three distinct sections.");
  return transaction(() => {
    requireRecruiter(actor, domainId);
    if (input.data.publish && actor.role !== "function_owner") throw unavailable();
    const current = recruitmentDesign(actor, domainId);
    if (current.revision !== input.data.revision) throw changed();
    const revision = current.revision + 1;
    db().prepare(`INSERT INTO recruitment_designs (domain_id, draft_json, revision, published_json, published_revision)
      VALUES (?, ?, ?, ?, ?) ON CONFLICT(domain_id) DO UPDATE SET draft_json = excluded.draft_json,
      revision = excluded.revision, published_json = CASE WHEN ? THEN excluded.published_json ELSE published_json END,
      published_revision = CASE WHEN ? THEN excluded.published_revision ELSE published_revision END`)
      .run(domainId, JSON.stringify(design), revision, input.data.publish ? JSON.stringify(design) : null,
        input.data.publish ? revision : null, Number(input.data.publish), Number(input.data.publish));
    db().prepare(`INSERT INTO recruitment_design_events (domain_id, revision, definition_json, published, actor_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(domainId, revision, JSON.stringify(design), Number(input.data.publish), actor.id, new Date().toISOString());
    return { revision };
  });
}
export function saveRecruitmentRole(actor: Actor, domainId: string, raw: unknown) {
  const input = z.object({ id: z.uuid(), revision: z.number().int().nonnegative(), draft: recruitmentRoleSchema }).strict().safeParse(raw);
  if (!input.success) throw new WorkflowError("Enter the role title, location, overview, responsibilities, and requirements.");
  return transaction(() => {
    requireRecruiter(actor, domainId);
    const { id, revision, draft } = input.data;
    const current = db().prepare("SELECT domain_id, draft_json, revision, created_by FROM recruitment_roles WHERE id = ?")
      .get(id) as { domain_id: string; draft_json: string; revision: number; created_by: string } | undefined;
    if (current && current.domain_id !== domainId) throw unavailable();
    if (current && revision === 0 && current.created_by === actor.id && current.draft_json === JSON.stringify(draft)) return { id };
    if ((current?.revision ?? 0) !== revision) throw changed();
    const now = new Date().toISOString();
    if (current) db().prepare("UPDATE recruitment_roles SET draft_json = ?, revision = revision + 1, updated_at = ? WHERE id = ?")
      .run(JSON.stringify(draft), now, id);
    else db().prepare(`INSERT INTO recruitment_roles (id, domain_id, draft_json, created_by, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(id, domainId, JSON.stringify(draft), actor.id, now, now);
    db().prepare(`INSERT INTO recruitment_role_events (role_id, action, actor_id, created_at)
      VALUES (?, 'Draft saved', ?, ?)`).run(id, actor.id, now);
    return { id };
  });
}
export function publishRecruitmentRole(actor: Actor, domainId: string, id: string, revision: number, close = false) {
  return transaction(() => {
    requireRecruiter(actor, domainId);
    if (actor.role !== "function_owner") throw unavailable();
    const role = recruitmentRole(actor, domainId, id);
    if (role.revision !== revision) throw changed();
    const version = (role.publishedVersion ?? 0) + 1;
    if (!close) db().prepare(`INSERT INTO recruitment_role_versions (role_id, version, definition_json, published_by, created_at)
      VALUES (?, ?, ?, ?, ?)`).run(id, version, JSON.stringify(role.draft), actor.id, new Date().toISOString());
    db().prepare(`UPDATE recruitment_roles SET accepting = ?, published_version = ?, revision = revision + 1 WHERE id = ?`)
      .run(close ? 0 : 1, close ? role.publishedVersion : version, id);
    db().prepare(`INSERT INTO recruitment_role_events (role_id, action, actor_id, created_at)
      VALUES (?, ?, ?, ?)`).run(id, close ? "closed" : "published", actor.id, new Date().toISOString());
  });
}
type CandidateRow = CandidateDetails & { id: string; roleId: string; roleVersion: number | null; stage: keyof typeof recruitmentStages;
  source: "application" | "recruiter"; revision: number; nextStep: string; nextDate: string; createdAt: string;
  reviewStatus: "none" | "pending" | "completed"; reviewerId: string | null; reviewRequestedBy: string | null; reviewOutcome: "advance" | "hold" | "decline" | null };
const candidateSelect = `SELECT id, role_id AS roleId, role_version AS roleVersion, name, email, headline, location, summary,
  experience, stage, source, revision, next_step AS nextStep, next_date AS nextDate, created_at AS createdAt,
  review_status AS reviewStatus, reviewer_id AS reviewerId, review_requested_by AS reviewRequestedBy, review_outcome AS reviewOutcome FROM recruitment_candidates`;
export function recruitmentWorkspace(actor: Actor, domainId: string) {
  const domain = requireRecruitmentAccess(actor, domainId);
  const roleScope = domain.canRecruit ? "" : ` AND (hiring_manager_id = ? OR id IN (SELECT role_id FROM recruitment_candidates WHERE domain_id = ? AND reviewer_id = ? AND review_status <> 'none'))`;
  const roles = (db().prepare(roleSelect + ` WHERE domain_id = ?${roleScope} ORDER BY created_at DESC`)
    .all(...(domain.canRecruit ? [domainId] : [domainId, actor.id, domainId, actor.id])) as RoleRow[])
    .map((row) => ({ ...row, draft: recruitmentRoleSchema.parse(JSON.parse(row.draft)) }));
  const candidates = db().prepare(`SELECT id, role_id AS roleId, name, headline, location, stage, next_date AS nextDate, review_status AS reviewStatus
    FROM recruitment_candidates WHERE domain_id = ?${domain.canRecruit ? "" : " AND reviewer_id = ? AND review_status <> 'none'"} ORDER BY updated_at DESC LIMIT 200`)
    .all(...(domain.canRecruit ? [domainId] : [domainId, actor.id])) as
    Pick<CandidateRow, "id" | "roleId" | "name" | "headline" | "location" | "stage" | "nextDate" | "reviewStatus">[];
  return { domain, roles, candidates, design: readRecruitmentDesign(domainId, domain.name) };
}
export function recruitmentCandidate(actor: Actor, domainId: string, id: string) {
  const access = requireRecruitmentAccess(actor, domainId);
  const candidate = db().prepare(candidateSelect + " WHERE domain_id = ? AND id = ?").get(domainId, id) as CandidateRow | undefined;
  if (!candidate) throw unavailable();
  if (!access.canRecruit && (candidate.reviewerId !== actor.id || candidate.reviewStatus === "none")) throw unavailable();
  const role = recruitmentRole(actor, domainId, candidate.roleId);
  const version = candidate.roleVersion === null ? null : db().prepare(`SELECT definition_json FROM recruitment_role_versions
    WHERE role_id = ? AND version = ?`).get(candidate.roleId, candidate.roleVersion) as { definition_json: string } | undefined;
  const events = db().prepare(`SELECT e.id, e.action, e.note, e.stage, e.created_at AS at, u.name AS actorName, a.name AS assigneeName
    FROM recruitment_candidate_events e LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN users a ON a.id = e.assigned_id WHERE candidate_id = ? ORDER BY e.id DESC`)
    .all(id) as { id: number; action: string; note: string; stage: keyof typeof recruitmentStages; at: string; actorName: string | null; assigneeName: string | null }[];
  const reviewer = candidate.reviewerId ? accountById(candidate.reviewerId) : undefined;
  return { candidate: { ...candidate }, role: version ? recruitmentRoleSchema.parse(JSON.parse(version.definition_json)) : role.draft,
    events, design: readRecruitmentDesign(domainId, access.name).draft, canRecruit: access.canRecruit,
    canReview: access.accessRole === "hiring_manager" && candidate.reviewerId === actor.id && candidate.reviewStatus === "pending",
    reviewerName: reviewer?.name ?? null, hasCv: Boolean(db().prepare("SELECT 1 FROM recruitment_candidate_cvs WHERE candidate_id = ?").get(id)) };
}
function insertCandidate(domainId: string, roleId: string, version: number | null, id: string, data: CandidateDetails, actor: Actor | null) {
  const now = new Date().toISOString();
  const hash = createHash("sha256").update(JSON.stringify({ roleId, ...data })).digest("hex");
  db().prepare(`INSERT INTO recruitment_candidates (id, domain_id, role_id, role_version, name, email, headline, location, summary,
    experience, source, created_by, created_at, updated_at, input_hash, consent_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, domainId, roleId, version, data.name, data.email, data.headline, data.location, data.summary, data.experience,
      actor ? "recruiter" : "application", actor?.id ?? null, now, now, hash, actor ? null : now);
  db().prepare(`INSERT INTO recruitment_candidate_events (candidate_id, action, note, stage, actor_id, created_at)
    VALUES (?, ?, '', 'new', ?, ?)`).run(id, actor ? "Candidate added" : "Application received", actor?.id ?? null, now);
}
export function addRecruitmentCandidate(actor: Actor, domainId: string, raw: unknown) {
  return addCandidateRecord(actor, domainId, raw);
}
type CvAttachment = { filename: string; mediaType: string; bytes: Buffer; digest: string };
function addCandidateRecord(actor: Actor, domainId: string, raw: unknown, cv?: CvAttachment) {
  const input = z.object({ id: z.uuid(), roleId: z.uuid(), details: candidateDetailsSchema }).strict().safeParse(raw);
  if (!input.success) throw new WorkflowError("Enter a candidate name, email, role, and brief background.");
  return transaction(() => {
    requireRecruiter(actor, domainId);
    const { id, roleId, details } = input.data;
    recruitmentRole(actor, domainId, roleId);
    const existing = db().prepare("SELECT id, input_hash, created_by FROM recruitment_candidates WHERE id = ? AND domain_id = ?")
      .get(id, domainId) as { id: string; input_hash: string; created_by: string } | undefined;
    const hash = createHash("sha256").update(JSON.stringify({ roleId, ...details })).digest("hex");
    if (existing?.created_by === actor.id && existing.input_hash === hash) {
      if (cv && (db().prepare("SELECT digest FROM recruitment_candidate_cvs WHERE candidate_id = ?").get(id) as { digest: string } | undefined)?.digest !== cv.digest) throw changed();
      return { id };
    }
    if (existing) throw changed();
    if (db().prepare("SELECT 1 FROM recruitment_candidates WHERE role_id = ? AND email = ? COLLATE NOCASE").get(roleId, details.email))
      throw new WorkflowError("This candidate is already recorded for this role.", 409);
    insertCandidate(domainId, roleId, null, id, details, actor);
    if (cv) db().prepare(`INSERT INTO recruitment_candidate_cvs (candidate_id, filename, media_type, content, digest, created_by, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, cv.filename, cv.mediaType, cv.bytes, cv.digest, actor.id, new Date().toISOString());
    return { id };
  });
}
async function readRecruitmentCv(actor: Actor, domainId: string, file: File) {
  requireRecruiter(actor, domainId);
  if (!(file instanceof File) || !recruitmentToolManifest.imports.cv.extensions.some((extension) => file.name.toLowerCase().endsWith(`.${extension}`)) ||
    !file.size || file.size > recruitmentToolManifest.imports.cv.max_bytes)
    throw new WorkflowError("Choose a PDF or Word (.docx) CV up to 5 MB.");
  const bytes = Buffer.from(await file.arrayBuffer());
  const extracted = await extractDocument(file.name, bytes);
  requireRecruiter(actor, domainId);
  return { ...extracted, bytes, digest: createHash("sha256").update(bytes).digest("hex") };
}
export async function previewRecruitmentCv(actor: Actor, domainId: string, file: File) {
  const cv = await readRecruitmentCv(actor, domainId, file);
  const firstLine = cv.text.split(/\r?\n/).map((line) => line.trim()).find(Boolean) ?? "";
  const name = /^[\p{L}][\p{L} .’'-]{1,99}$/u.test(firstLine) ? firstLine : "";
  const email = cv.text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0] ?? "";
  return { filename: cv.filename, digest: cv.digest, extractedChars: cv.text.length, truncated: cv.text.length > 8000,
    details: { name, email, headline: "", location: "", summary: "", experience: cv.text.slice(0, 8000) } };
}
export async function addRecruitmentCandidateCv(actor: Actor, domainId: string, raw: unknown, file: File, expectedDigest: string) {
  const cv = await readRecruitmentCv(actor, domainId, file);
  if (cv.digest !== expectedDigest) throw new WorkflowError("The CV changed. Read and review it again before saving.", 409);
  return addCandidateRecord(actor, domainId, raw, cv);
}
export function recruitmentCandidateCv(actor: Actor, domainId: string, candidateId: string) {
  recruitmentCandidate(actor, domainId, candidateId);
  const cv = db().prepare("SELECT filename, media_type AS mediaType, content FROM recruitment_candidate_cvs WHERE candidate_id = ?")
    .get(candidateId) as { filename: string; mediaType: string; content: Uint8Array } | undefined;
  if (!cv) throw unavailable();
  return cv;
}
export function updateRecruitmentCandidate(actor: Actor, domainId: string, id: string, raw: unknown) {
  const input = z.object({ revision: z.number().int().positive(), stage: z.enum(["new", "review", "interview", "offer", "hired", "closed"]),
    nextStep: z.string().trim().max(1000), nextDate: z.union([z.literal(""), z.iso.date()]),
    note: z.string().trim().min(5).max(2000) }).strict().safeParse(raw);
  if (!input.success) throw new WorkflowError("Add a short update and check the next-step date.");
  return transaction(() => {
    requireRecruiter(actor, domainId);
    const { candidate } = recruitmentCandidate(actor, domainId, id);
    if (candidate.revision !== input.data.revision) throw changed();
    const { stage, nextStep, nextDate, note } = input.data;
    if (candidate.reviewStatus === "pending") throw new WorkflowError("This candidate is awaiting hiring manager review. Wait for feedback or recall the review.", 409);
    if (recruitmentStageRequiresReview(candidate.stage, stage) && candidate.reviewStatus !== "completed")
      throw new WorkflowError("Send this candidate for hiring manager review before moving to this stage.");
    const at = new Date().toISOString();
    db().prepare(`UPDATE recruitment_candidates SET stage = ?, next_step = ?, next_date = ?, revision = revision + 1,
      updated_at = ? WHERE id = ?`).run(stage, nextStep, nextDate, at, id);
    db().prepare(`INSERT INTO recruitment_candidate_events (candidate_id, action, note, stage, actor_id, created_at)
      VALUES (?, ?, ?, ?, ?, ?)`).run(id, stage === candidate.stage ? "Update recorded" : "Stage updated", note, stage, actor.id, at);
  });
}
export function recruitmentHiringManagers(actor: Actor, domainId: string) {
  requireRecruiter(actor, domainId);
  const users = db().prepare(`SELECT u.id FROM users u JOIN domain_memberships m ON m.user_id = u.id WHERE m.domain_id = ?`)
    .all(domainId) as { id: string }[];
  return users.flatMap(({ id }) => {
    const user = accountById(id);
    return user && recruitmentAccessRole(user, domainId) === "hiring_manager" ? [{ id, name: user.name }] : [];
  });
}
export function assignRecruitmentHiringManager(actor: Actor, domainId: string, raw: unknown) {
  const parsed = z.object({ roleId: z.uuid(), userId: z.uuid().nullable(), revision: z.number().int().positive() }).strict().safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose a vacancy and a current hiring manager.");
  return transaction(() => {
    requireRecruiter(actor, domainId);
    const { roleId, userId, revision } = parsed.data;
    const role = recruitmentRole(actor, domainId, roleId);
    if (role.revision !== revision) throw changed();
    if (userId && !recruitmentHiringManagers(actor, domainId).some(({ id }) => id === userId))
      throw new WorkflowError("Give this department member the Hiring manager tool role before assigning a vacancy.");
    db().prepare("UPDATE recruitment_roles SET hiring_manager_id = ?, revision = revision + 1 WHERE id = ?").run(userId, roleId);
    db().prepare(`INSERT INTO recruitment_role_events (role_id, action, actor_id, created_at)
      VALUES (?, 'Hiring manager assigned', ?, ?)`).run(roleId, actor.id, new Date().toISOString());
  });
}
export function requestRecruitmentReview(actor: Actor, domainId: string, id: string, raw: unknown) {
  const parsed = z.object({ revision: z.number().int().positive(), note: z.string().trim().min(5).max(2000), recall: z.boolean() }).strict().safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Add a short note for the hiring manager.");
  return transaction(() => {
    requireRecruiter(actor, domainId);
    const { candidate } = recruitmentCandidate(actor, domainId, id);
    const { revision, note, recall } = parsed.data;
    if (candidate.revision !== revision) throw changed();
    if (recall ? candidate.reviewStatus !== "pending" : candidate.reviewStatus === "pending" ||
      (recruitmentToolManifest.workflow.terminal_stages as readonly string[]).includes(candidate.stage)) throw changed();
    const vacancy = recruitmentRole(actor, domainId, candidate.roleId);
    const manager = vacancy.hiringManagerId ? accountById(vacancy.hiringManagerId) : undefined;
    if (!recall && (!manager || manager.id === actor.id || recruitmentAccessRole(manager, domainId) !== "hiring_manager"))
      throw new WorkflowError("Assign another current Hiring manager to this vacancy before sending a candidate.");
    db().prepare(`UPDATE recruitment_candidates SET review_status = ?, reviewer_id = ?, review_requested_by = ?, review_outcome = NULL,
      stage = 'review', revision = revision + 1, updated_at = ? WHERE id = ?`)
      .run(recall ? "none" : "pending", recall ? null : manager!.id, recall ? null : actor.id, new Date().toISOString(), id);
    db().prepare(`INSERT INTO recruitment_candidate_events (candidate_id, action, note, stage, actor_id, assigned_id, created_at)
      VALUES (?, ?, ?, 'review', ?, ?, ?)`).run(id, recall ? "Manager review recalled" : "Sent for hiring manager review", note, actor.id,
        recall ? candidate.reviewerId : manager!.id, new Date().toISOString());
  });
}
export function reviewRecruitmentCandidate(actor: Actor, domainId: string, id: string, raw: unknown) {
  const parsed = z.object({ revision: z.number().int().positive(), outcome: z.enum(["advance", "hold", "decline"]),
    note: z.string().trim().min(5).max(2000) }).strict().safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose a recommendation and record your feedback.");
  return transaction(() => {
    const record = recruitmentCandidate(actor, domainId, id);
    if (!record.canReview) throw unavailable();
    if (record.candidate.revision !== parsed.data.revision) throw changed();
    db().prepare(`UPDATE recruitment_candidates SET review_status = 'completed', review_outcome = ?,
      revision = revision + 1, updated_at = ? WHERE id = ?`).run(parsed.data.outcome, new Date().toISOString(), id);
    db().prepare(`INSERT INTO recruitment_candidate_events (candidate_id, action, note, stage, actor_id, created_at)
      VALUES (?, ?, ?, 'review', ?, ?)`).run(id, `Manager recommendation: ${parsed.data.outcome}`, parsed.data.note, actor.id, new Date().toISOString());
  });
}
export function assignedRecruitmentWork(actor: Actor) {
  const rows = db().prepare(`SELECT id, domain_id AS domainId, name, next_date AS due, review_status AS status FROM recruitment_candidates
    WHERE (reviewer_id = ? AND review_status = 'pending') OR (review_requested_by = ? AND review_status = 'completed' AND stage = 'review')`)
    .all(actor.id, actor.id) as { id: string; domainId: string; name: string; due: string; status: string }[];
  return rows.flatMap((row) => {
    const access = recruitmentAccessRole(actor, row.domainId);
    if (!access || (row.status === "pending" ? access !== "hiring_manager" : access === "hiring_manager")) return [];
    return [{ id: row.id, domainId: row.domainId, title: row.name, due: row.due || undefined,
      detail: row.status === "pending" ? "Review candidate" : "Review hiring manager feedback", href: `/recruitment/${row.domainId}/candidates/${row.id}` }];
  });
}
export function previewRecruitmentCsv(actor: Actor, domainId: string, roleId: string, text: unknown) {
  requireRecruiter(actor, domainId); recruitmentRole(actor, domainId, roleId);
  const rows = parseRecruitmentCsv(text);
  const existing = new Set((db().prepare("SELECT email FROM recruitment_candidates WHERE domain_id = ? AND role_id = ?")
    .all(domainId, roleId) as { email: string }[]).map(({ email }) => email));
  return { rows: rows.map((row) => ({ ...row, exists: existing.has(row.email) })),
    digest: createHash("sha256").update(JSON.stringify({ roleId, text })).digest("hex") };
}
export function importRecruitmentCsv(actor: Actor, domainId: string, raw: unknown) {
  const input = z.object({ roleId: z.uuid(), text: z.string().max(500_000), digest: z.string().regex(/^[a-f0-9]{64}$/) }).strict().safeParse(raw);
  if (!input.success) throw new WorkflowError("Review a candidate CSV before importing it.");
  return transaction(() => {
    const preview = previewRecruitmentCsv(actor, domainId, input.data.roleId, input.data.text);
    if (preview.digest !== input.data.digest) throw new WorkflowError("The CSV changed. Preview it again before importing.", 409);
    const newRows = preview.rows.filter(({ exists }) => !exists);
    for (const { exists: _exists, ...details } of newRows) {
      const id = randomUUID();
      insertCandidate(domainId, input.data.roleId, null, id, details, actor);
      db().prepare("UPDATE recruitment_candidate_events SET action = 'Imported from CSV' WHERE candidate_id = ?").run(id);
    }
    return { imported: newRows.length, skipped: preview.rows.length - newRows.length };
  });
}
function publicDepartment(domainId: string) {
  const row = db().prepare(`SELECT d.id, d.name, s.published_json AS design FROM domains d
    JOIN module_tools t ON t.domain_id = d.id AND t.tool_id = 'recruitment'
    LEFT JOIN recruitment_designs s ON s.domain_id = d.id WHERE d.id = ?`).get(domainId) as
    { id: string; name: string; design: string | null } | undefined;
  if (!row) throw unavailable();
  return { id: row.id, design: row.design ? validRecruitmentDesign(JSON.parse(row.design))! : defaultRecruitmentDesign(row.name) };
}
export function publicRecruitmentRoles(domainId: string) {
  const department = publicDepartment(domainId);
  const roles = db().prepare(`SELECT r.id, v.definition_json AS definition FROM recruitment_roles r
    JOIN recruitment_role_versions v ON v.role_id = r.id AND v.version = r.published_version
    WHERE r.domain_id = ? AND r.accepting = 1 ORDER BY v.created_at DESC`).all(domainId) as { id: string; definition: string }[];
  if (!roles.length && !db().prepare("SELECT 1 FROM recruitment_roles WHERE domain_id = ? AND published_version IS NOT NULL").get(domainId))
    throw unavailable();
  return { ...department, roles: roles.map(({ id, definition }) => ({ id, ...recruitmentRoleSchema.parse(JSON.parse(definition)) })) };
}
export function publicRecruitmentRole(domainId: string, roleId: string) {
  const department = publicDepartment(domainId);
  const row = db().prepare(`SELECT r.published_version AS version, v.definition_json AS definition FROM recruitment_roles r
    JOIN recruitment_role_versions v ON v.role_id = r.id AND v.version = r.published_version
    WHERE r.domain_id = ? AND r.id = ? AND r.accepting = 1`).get(domainId, roleId) as
    { version: number; definition: string } | undefined;
  if (!row) throw unavailable();
  return { ...department, roleId, version: row.version, role: recruitmentRoleSchema.parse(JSON.parse(row.definition)) };
}
export function submitRecruitmentApplication(domainId: string, roleId: string, raw: unknown) {
  const input = z.object({ id: z.uuid(), version: z.number().int().positive(), details: candidateDetailsSchema,
    consent: z.literal(true), website: z.literal("") }).strict().safeParse(raw);
  if (!input.success) throw new WorkflowError("Check your name, email, background, and consent before applying.");
  return transaction(() => {
    const { id, version, details } = input.data;
    const prior = db().prepare(`SELECT input_hash FROM recruitment_candidates WHERE domain_id = ? AND role_id = ? AND id = ?`)
      .get(domainId, roleId, id) as { input_hash: string } | undefined;
    const hash = createHash("sha256").update(JSON.stringify({ roleId, ...details })).digest("hex");
    if (prior?.input_hash === hash) return { received: true };
    // Other public requests resolve only a currently open, published role.
    const current = publicRecruitmentRole(domainId, roleId);
    if (db().prepare("SELECT 1 FROM recruitment_candidates WHERE domain_id = ? AND role_id = ? AND (id = ? OR email = ? COLLATE NOCASE)")
      .get(domainId, roleId, id, details.email)) return { received: true };
    if (version !== current.version) throw new WorkflowError("This role was updated. Load the latest role, review it, and send your application again.", 409);
    if (db().prepare("SELECT 1 FROM recruitment_candidates WHERE id = ?").get(id)) throw new WorkflowError("Start a new application and try again.", 409);
    insertCandidate(domainId, roleId, version, id, details, null);
    return { received: true };
  });
}
