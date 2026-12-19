import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { canManageDomain, canReadDomain, WorkflowError } from "./workflow";
import { agentSkill } from "./agent-skills";
import { sourceStructureSchema, type SourceStructure } from "./document-tools";
import { agentTemplate } from "./agent-templates";
import { organisationChart } from "./organisation";
import { toolObjectCatalog } from "./resource-links";

export const obligationSchema = z.object({
  title: z.string().trim().min(2).max(180),
  details: z.string().trim().min(2).max(2000),
  dueDate: z.iso.date().nullable(),
  owner: z.string().trim().max(160).nullable(),
  evidence: z.string().trim().min(2).max(700),
});
export const obligationListSchema = z.array(obligationSchema).min(1).max(25);
export type ObligationInput = z.input<typeof obligationSchema>;
export type OwnerCheck = { owner: string | null; matches: { id: string; name: string;
  jobTitle: string; department: string }[] };

const agentInput = z.object({ templateId: z.string().min(1).max(80), domainId: z.uuid(), name: z.string().trim().min(2).max(100),
  instructions: z.string().trim().max(2000),
  sourceTools: z.array(z.enum(["document", "spreadsheet"])).min(1).max(2).optional(),
  objectIds: z.array(z.string().min(1).max(100)).max(30).optional(),
  toolIds: z.array(z.string().min(1).max(100)).max(30).optional() });

type AgentRow = { id: string; domain_id: string; template_id: string; source_tools: string; name: string; instructions: string;
  status: "draft" | "active"; revision: number; created_by: string; updated_at: string };
type SourceRow = { id: string; agent_id: string; domain_id: string; filename: string; media_type: string;
  extracted_text: string; source_structure: string | null; uploaded_by: string; uploaded_at: string };
type RunRow = { id: string; agent_id: string; source_id: string; proposal: string;
  origin: "ai" | "manual"; skill_id: string | null; skill_version: number | null; status: "proposed" | "approved"; created_by: string; created_at: string;
  approved_by: string | null; approved_at: string | null; outcome: "returned" | "rejected" | null;
  reviewReason: string | null; reviewedBy: string | null; reviewedAt: string | null; addressedAt: string | null;
  ownerChecks: string | null };

function ownerChecks(actor: Actor, agentId: string, domainId: string,
  proposal: z.infer<typeof obligationListSchema>): OwnerCheck[] | null {
  const attached = db().prepare(`SELECT 1 FROM agent_tool_links atl
    JOIN agent_object_links aol ON aol.agent_id = atl.agent_id AND aol.object_id = 'employees'
    JOIN module_tools mt ON mt.domain_id = ? AND mt.tool_id = atl.tool_id
    JOIN module_objects mo ON mo.domain_id = mt.domain_id AND mo.object_id = aol.object_id
    JOIN tool_object_links tol ON tol.tool_id = atl.tool_id AND tol.object_id = aol.object_id
    WHERE atl.agent_id = ? AND atl.tool_id = 'organisation-chart'`).get(domainId, agentId);
  if (!attached) return null;
  const people = organisationChart(actor).people;
  const normalized = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
  return proposal.map((item) => ({ owner: item.owner,
    matches: item.owner ? people.filter((person) => normalized(person.name) === normalized(item.owner!))
      .map((person) => ({ id: person.id, name: person.name, jobTitle: person.jobTitle,
        department: person.department })) : [] }));
}

function missing() { return new WorkflowError("This agent is unavailable or you do not have access.", 404); }
function row(id: string) {
  return db().prepare("SELECT * FROM agent_definitions WHERE id = ?").get(id) as AgentRow | undefined;
}
function allowed(actor: Actor, id: string, manage = false) {
  const agent = row(id);
  if (!agent || !(manage ? canManageDomain(actor, agent.domain_id) : canReadDomain(actor, agent.domain_id))) throw missing();
  return agent;
}

// A process can point to an active agent. Discovery needs the supported
// template, never the agent's instructions, documents, runs or review history.
export function activeMapAgents(actor: Actor, domainId: string, limit: number) {
  if (!canReadDomain(actor, domainId)) throw missing();
  const rows = db().prepare(`SELECT id, name, template_id AS template FROM agent_definitions
    WHERE domain_id = ? AND status = 'active' ORDER BY name, id LIMIT ?`)
    .all(domainId, limit) as { id: string; name: string; template: string }[];
  return rows.flatMap(({ id, name, template }) => {
    const spec = agentTemplate(template);
    return spec ? [{ id, name, description: spec.description, input: spec.inputObjectName, output: spec.outputObjectName }] : [];
  });
}

export function listAgents(actor: Actor) {
  const rows = db().prepare(`SELECT a.id, a.name, a.status, a.template_id AS templateId, a.domain_id AS domainId, d.name AS moduleName,
    (SELECT COUNT(*) FROM agent_runs r WHERE r.agent_id = a.id AND r.status = 'proposed'
      AND NOT EXISTS (SELECT 1 FROM agent_run_reviews review WHERE review.run_id = r.id)) AS pendingCount,
    (SELECT COUNT(*) FROM agent_runs r JOIN agent_run_reviews review ON review.run_id = r.id
      WHERE r.agent_id = a.id AND r.created_by = ? AND review.outcome = 'returned'
      AND review.addressed_at IS NULL) AS returnedCount
    FROM agent_definitions a JOIN domains d ON d.id = a.domain_id ORDER BY a.updated_at DESC`)
    .all(actor.id) as { id: string; name: string; status: string; templateId: string; domainId: string; moduleName: string;
      pendingCount: number; returnedCount: number }[];
  return rows.filter((item) => canReadDomain(actor, item.domainId));
}

export function listPendingAgentReviews(actor: Actor) {
  return listAgents(actor).filter((agent) => agent.pendingCount > 0 && canManageDomain(actor, agent.domainId));
}

export function listReturnedAgentFeedback(actor: Actor) {
  return listAgents(actor).filter((agent) => agent.returnedCount > 0);
}

export function createAgent(actor: Actor, raw: z.input<typeof agentInput>) {
  const parsed = agentInput.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose a department and enter a valid agent name.");
  const input = parsed.data;
  const template = agentTemplate(input.templateId);
  if (!template) throw new WorkflowError("Choose a supported agent skill.");
  if (!canManageDomain(actor, input.domainId)) throw missing();
  const catalog = toolObjectCatalog(actor, input.domainId);
  const objectIds = [...new Set(input.objectIds ?? [])];
  const toolIds = [...new Set(input.toolIds ?? [])];
  if (objectIds.some((id) => !catalog.objects.some((item) => item.id === id)) ||
    toolIds.some((id) => !catalog.tools.some((item) => item.id === id)))
    throw new WorkflowError("Choose objects and tools available in this department.");
  const linkedObjects = toolIds.flatMap((toolId) => (db().prepare(`SELECT object_id AS id FROM tool_object_links WHERE tool_id = ?
    UNION SELECT object_id AS id FROM module_tool_object_links WHERE domain_id = ? AND tool_id = ?`)
    .all(toolId, input.domainId, toolId) as { id: string }[]).map((item) => item.id));
  if (linkedObjects.some((id) => !catalog.objects.some((item) => item.id === id)))
    throw new WorkflowError("Add the selected tool’s linked objects to this department first.");
  const sourceTools = [...new Set(input.sourceTools ?? template.sourceTools)];
  return transaction(() => {
    const id = randomUUID();
    const at = new Date().toISOString();
    db().prepare(`INSERT INTO agent_definitions
      (id, domain_id, template_id, source_tools, name, instructions, status, created_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?)`)
      .run(id, input.domainId, template.id, JSON.stringify(sourceTools), input.name, input.instructions, actor.id, at);
    for (const objectId of [template.inputObjectId, template.outputObjectId])
      db().prepare(`INSERT INTO module_objects (domain_id, object_id, added_by, added_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(domain_id, object_id) DO NOTHING`).run(input.domainId, objectId, actor.id, at);
    for (const [objectId, role] of [[template.inputObjectId, "input"], [template.outputObjectId, "output"]] as const)
      db().prepare(`INSERT INTO agent_object_links (agent_id, object_id, role, required, added_by, added_at)
        VALUES (?, ?, ?, 1, ?, ?)`).run(id, objectId, role, actor.id, at);
    for (const objectId of new Set([...objectIds, ...linkedObjects])) {
      if (objectId === template.inputObjectId || objectId === template.outputObjectId) continue;
      db().prepare(`INSERT OR IGNORE INTO agent_object_links
        (agent_id, object_id, role, required, added_by, added_at)
        VALUES (?, ?, 'reference', 0, ?, ?)`).run(id, objectId, actor.id, at);
      db().prepare(`INSERT INTO resource_link_events
        (domain_id, actor_id, link_kind, source_id, target_id, action, created_at)
        VALUES (?, ?, 'agent_object', ?, ?, 'attached', ?)`).run(input.domainId, actor.id, id, objectId, at);
    }
    for (const toolId of toolIds) {
      db().prepare(`INSERT INTO agent_tool_links (agent_id, tool_id, added_by, added_at)
        VALUES (?, ?, ?, ?)`).run(id, toolId, actor.id, at);
      db().prepare(`INSERT INTO resource_link_events
        (domain_id, actor_id, link_kind, source_id, target_id, action, created_at)
        VALUES (?, ?, 'agent_tool', ?, ?, 'attached', ?)`).run(input.domainId, actor.id, id, toolId, at);
    }
    return { id };
  });
}

export function saveAgent(actor: Actor, id: string, raw: { expectedRevision: number; name: string;
  instructions: string; activate: boolean }) {
  const agent = allowed(actor, id, true);
  const parsed = agentInput.omit({ domainId: true, templateId: true }).extend({ expectedRevision: z.number().int().positive(),
    activate: z.boolean() }).safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Enter a valid agent name and keep guidance under 2,000 characters.");
  if (agent.revision !== parsed.data.expectedRevision) throw new WorkflowError("This agent changed. Reload before saving.", 409);
  const status = parsed.data.activate ? "active" : agent.status;
  const changed = db().prepare(`UPDATE agent_definitions SET name = ?, instructions = ?, status = ?,
    revision = revision + 1, updated_at = ? WHERE id = ? AND revision = ?`)
    .run(parsed.data.name, parsed.data.instructions, status, new Date().toISOString(), id, agent.revision);
  if (!changed.changes) throw new WorkflowError("This agent changed. Reload before saving.", 409);
  return { revision: agent.revision + 1, status };
}

export function agentDetail(actor: Actor, id: string) {
  const agent = allowed(actor, id);
  const domain = db().prepare("SELECT name FROM domains WHERE id = ?").get(agent.domain_id) as { name: string };
  const sources = db().prepare(`SELECT id, filename, media_type AS mediaType,
    uploaded_by AS uploadedBy, uploaded_at AS uploadedAt FROM agent_sources
    WHERE agent_id = ? ORDER BY uploaded_at DESC`).all(id);
  const runs = (db().prepare(`SELECT r.*, review.outcome, review.reason AS reviewReason,
    reviewer.name AS reviewedBy, review.reviewed_at AS reviewedAt, review.addressed_at AS addressedAt,
    (SELECT result_json FROM agent_tool_runs tool_run WHERE tool_run.run_id = r.id
      AND tool_run.tool_id = 'organisation-chart') AS ownerChecks
    FROM agent_runs r LEFT JOIN agent_run_reviews review ON review.run_id = r.id
    LEFT JOIN users reviewer ON reviewer.id = review.reviewed_by
    WHERE r.agent_id = ? ORDER BY r.created_at DESC`)
    .all(id) as RunRow[]).map((run) => ({ ...run, status: run.outcome ?? run.status, isOwn: run.created_by === actor.id,
      proposal: JSON.parse(run.proposal) as z.infer<typeof obligationListSchema>,
      ownerChecks: run.ownerChecks ? JSON.parse(run.ownerChecks) as OwnerCheck[] : null }));
  const obligations = db().prepare(`SELECT o.id, o.source_id AS sourceId, o.title, o.details,
    o.due_date AS dueDate, o.owner, o.evidence, o.approved_at AS approvedAt, u.name AS approvedBy
    FROM obligations o JOIN users u ON u.id = o.approved_by
    WHERE o.agent_id = ? ORDER BY o.approved_at DESC`).all(id);
  return { id, domainId: agent.domain_id, templateId: agent.template_id, moduleName: domain.name, name: agent.name,
    instructions: agent.instructions, sourceTools: JSON.parse(agent.source_tools) as ("document" | "spreadsheet")[],
    status: agent.status, revision: agent.revision,
    canManage: canManageDomain(actor, agent.domain_id), sources: sources.map((item) => ({ ...item })), runs,
    obligations: obligations.map((item) => ({ ...item })) };
}

export function sourceForAgent(actor: Actor, agentId: string, sourceId: string) {
  allowed(actor, agentId);
  const source = db().prepare("SELECT * FROM agent_sources WHERE id = ? AND agent_id = ?")
    .get(sourceId, agentId) as SourceRow | undefined;
  if (!source) throw missing();
  return source;
}

export function requireActiveAgent(actor: Actor, id: string) {
  const agent = allowed(actor, id);
  if (agent.status !== "active") throw new WorkflowError("A department admin must activate this agent first.", 409);
  return agent;
}

export function agentReviewSource(actor: Actor, agentId: string, sourceId: string, skillId: string) {
  const agent = requireActiveAgent(actor, agentId);
  const template = agentTemplate(agent.template_id);
  if (!template?.reviewSkillIds.some((id) => id === skillId)) throw missing();
  return sourceForAgent(actor, agentId, sourceId).extracted_text;
}

export function readSourceStructure(source: SourceRow): SourceStructure | null {
  if (!source.source_structure) return null;
  return sourceStructureSchema.parse(JSON.parse(source.source_structure));
}

export function agentExtractionContext(actor: Actor, agentId: string, sourceId: string) {
  const agent = requireActiveAgent(actor, agentId);
  const template = agentTemplate(agent.template_id);
  const skill = template && agentSkill(template.skillId);
  if (!skill) throw new WorkflowError("This agent’s extraction skill is unavailable.", 409);
  const source = sourceForAgent(actor, agentId, sourceId);
  const structure = readSourceStructure(source);
  return { skill, guidance: agent.instructions, sourceId: source.id, filename: source.filename,
    text: source.extracted_text,
    structure: structure ?? { kind: "document" as const, version: 1 as const,
      sections: [{ number: 1, text: source.extracted_text }] } };
}

export function saveSource(actor: Actor, agentId: string, file: {
  filename: string; mediaType: string; text: string; bytes: Buffer; structure?: SourceStructure }) {
  const agent = requireActiveAgent(actor, agentId);
  const structure = file.structure ? sourceStructureSchema.parse(file.structure) : null;
  const kind = structure?.kind ?? (/\.(csv|xlsx)$/i.test(file.filename) ? "spreadsheet" : "document");
  if (!(JSON.parse(agent.source_tools) as string[]).includes(kind))
    throw new WorkflowError("This conversion tool is unavailable for the agent.", 409);
  const id = randomUUID();
  db().prepare(`INSERT INTO agent_sources
    (id, agent_id, domain_id, filename, media_type, bytes, extracted_text, source_structure, uploaded_by, uploaded_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, agentId, agent.domain_id, file.filename, file.mediaType, file.bytes, file.text,
      structure ? JSON.stringify(structure) : null, actor.id, new Date().toISOString());
  return { id };
}

export function saveProposal(actor: Actor, agentId: string, sourceId: string,
  raw: unknown, origin: "ai" | "manual") {
  const source = sourceForAgent(actor, agentId, sourceId);
  const template = origin === "ai" ? agentTemplate(requireActiveAgent(actor, agentId).template_id) : undefined;
  const skill = template && agentSkill(template.skillId);
  if (origin === "ai" && !skill) throw new WorkflowError("This agent’s extraction skill is unavailable.", 409);
  const parsed = obligationListSchema.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Add 1 to 25 obligations with a title, details, and source quote.");
  return transaction(() => {
    const at = new Date().toISOString();
    const id = insertProposal(actor, source, parsed.data, origin, at, skill);
    db().prepare(`UPDATE agent_run_reviews SET addressed_at = ? WHERE outcome = 'returned' AND addressed_at IS NULL
      AND run_id IN (SELECT id FROM agent_runs WHERE agent_id = ? AND source_id = ? AND created_by = ? AND id <> ?)`)
      .run(at, agentId, sourceId, actor.id, id);
    return { id };
  });
}

function insertProposal(actor: Actor, source: SourceRow, items: z.infer<typeof obligationListSchema>,
  origin: "ai" | "manual", at: string, skill?: { id: string; version: number }) {
  const id = randomUUID();
  db().prepare(`INSERT INTO agent_runs
    (id, agent_id, source_id, proposal, origin, skill_id, skill_version, status, created_by, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 'proposed', ?, ?)`)
    .run(id, source.agent_id, source.id, JSON.stringify(items), origin, skill?.id ?? null, skill?.version ?? null, actor.id, at);
  const checks = ownerChecks(actor, source.agent_id, source.domain_id, items);
  if (checks) db().prepare(`INSERT INTO agent_tool_runs
    (run_id, tool_id, result_json, executed_by, executed_at) VALUES (?, 'organisation-chart', ?, ?, ?)`)
    .run(id, JSON.stringify(checks), actor.id, at);
  return id;
}

export function reviseReturnedProposal(actor: Actor, agentId: string, runId: string, raw: unknown) {
  requireActiveAgent(actor, agentId);
  const parsed = obligationListSchema.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Add 1 to 25 obligations with a title, details, and source quote.");
  return transaction(() => {
    const run = db().prepare(`SELECT r.source_id AS sourceId, review.outcome, review.addressed_at AS addressedAt
      FROM agent_runs r JOIN agent_run_reviews review ON review.run_id = r.id
      WHERE r.id = ? AND r.agent_id = ? AND r.created_by = ?`).get(runId, agentId, actor.id) as
      { sourceId: string; outcome: string; addressedAt: string | null } | undefined;
    if (!run) throw missing();
    if (run.outcome !== "returned" || run.addressedAt) throw new WorkflowError("This proposal is no longer awaiting revision.", 409);

    const source = sourceForAgent(actor, agentId, run.sourceId);
    const at = new Date().toISOString();
    const id = insertProposal(actor, source, parsed.data, "manual", at);
    db().prepare("UPDATE agent_run_reviews SET addressed_at = ? WHERE run_id = ?").run(at, runId);
    return { id };
  });
}

export function approveProposal(actor: Actor, agentId: string, runId: string, raw: unknown) {
  allowed(actor, agentId, true);
  const parsed = obligationListSchema.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Review every obligation before approval.");
  return transaction(() => {
    const run = db().prepare("SELECT * FROM agent_runs WHERE id = ? AND agent_id = ?")
      .get(runId, agentId) as RunRow | undefined;
    if (!run || run.status !== "proposed" || db().prepare("SELECT 1 FROM agent_run_reviews WHERE run_id = ?").get(runId))
      throw new WorkflowError("This proposal has already been handled.", 409);
    const source = sourceForAgent(actor, agentId, run.source_id);
    for (const item of parsed.data) {
      if (!source.extracted_text.includes(item.evidence))
        throw new WorkflowError(`The source quote for “${item.title}” is not in the uploaded file.`);
    }
    const at = new Date().toISOString();
    for (const item of parsed.data) db().prepare(`INSERT INTO obligations
      (id, domain_id, agent_id, source_id, run_id, title, details, due_date, owner, evidence, approved_by, approved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(randomUUID(), source.domain_id, agentId, source.id, runId, item.title, item.details,
        item.dueDate, item.owner, item.evidence, actor.id, at);
    db().prepare("UPDATE agent_runs SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?")
      .run(actor.id, at, runId);
    return { count: parsed.data.length };
  });
}

export function reviewProposal(actor: Actor, agentId: string, runId: string,
  outcome: "returned" | "rejected", reason: string) {
  allowed(actor, agentId, true);
  const parsed = z.object({ runId: z.uuid(), outcome: z.enum(["returned", "rejected"]),
    reason: z.string().trim().min(5).max(1000) }).safeParse({ runId, outcome, reason });
  if (!parsed.success) throw new WorkflowError("Explain the decision in at least 5 characters.");
  return transaction(() => {
    const run = db().prepare("SELECT status FROM agent_runs WHERE id = ? AND agent_id = ?")
      .get(runId, agentId) as { status: string } | undefined;
    if (!run || run.status !== "proposed" || db().prepare("SELECT 1 FROM agent_run_reviews WHERE run_id = ?").get(runId))
      throw new WorkflowError("This proposal has already been handled.", 409);
    db().prepare(`INSERT INTO agent_run_reviews (run_id, outcome, reason, reviewed_by, reviewed_at)
      VALUES (?, ?, ?, ?, ?)`).run(runId, parsed.data.outcome, parsed.data.reason, actor.id, new Date().toISOString());
    return { outcome: parsed.data.outcome };
  });
}
