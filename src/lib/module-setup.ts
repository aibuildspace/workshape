import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { workspaceTemplate } from "./workspace-templates";
import { canManageDomain, listDomains, listEditableProcesses, listPublishedProcesses, processDomainAssignments, WorkflowError } from "./workflow";

type Proposal = { id: string; actor_id: string; template_id: string; created_at: string; approved_at: string | null };

function unavailable() {
  return new WorkflowError("This department is unavailable or you do not have access.", 404);
}

function moduleRow(id: string) {
  return db().prepare("SELECT 1 FROM domains WHERE id = ?").get(id);
}

export function listModules(_actor: Actor) {
  const rows = db().prepare("SELECT id, name, description FROM domains ORDER BY name COLLATE NOCASE")
    .all() as { id: string; name: string; description: string }[];
  return rows.map((domain) => ({ ...domain, href: `/modules/${domain.id}` }));
}

export function moduleDetail(actor: Actor, id: string) {
  const module = db().prepare(`SELECT d.id, d.name, d.description, u.name AS ownerName
    FROM domains d JOIN users u ON u.id = d.created_by WHERE d.id = ?`).get(id) as
    { id: string; name: string; description: string; ownerName: string } | undefined;
  if (!module) throw unavailable();
  const tools = db().prepare(`SELECT t.id, t.name, t.description FROM module_tools mt
    JOIN tools t ON t.id = mt.tool_id WHERE mt.domain_id = ? ORDER BY t.name`)
    .all(id) as { id: string; name: string; description: string }[];
  const objects = db().prepare(`SELECT o.id, o.name, o.description FROM module_objects mo
    JOIN objects o ON o.id = mo.object_id WHERE mo.domain_id = ? ORDER BY o.name`)
    .all(id) as { id: string; name: string; description: string }[];
  const published = listPublishedProcesses();
  const editable = new Map(listEditableProcesses(actor).map((item) => [item.id, item]));
  const drafts = [...editable.values()].filter((item) => item.version === null);
  const assignments = processDomainAssignments([...published, ...drafts].map((item) => item.id));
  const apps = [
    ...published.map((item) => ({ id: item.id, name: item.definition.name, purpose: item.definition.purpose, version: item.version,
      canEdit: editable.has(item.id), dirty: editable.get(item.id)?.dirty ?? false })),
    ...drafts.map(({ id, name, version, dirty }) => ({ id, name, purpose: "", version, dirty, canEdit: true })),
  ].filter((item) => assignments.get(item.id) === id);
  const agents = db().prepare("SELECT id, name, status FROM agent_definitions WHERE domain_id = ? ORDER BY name")
    .all(id) as { id: string; name: string; status: string }[];
  const isMember = actor.role === "function_owner" || Boolean(db().prepare(
    "SELECT 1 FROM domain_memberships WHERE domain_id = ? AND user_id = ?").get(id, actor.id));
  const templateDrafts = isMember ? (db().prepare(`SELECT id, draft FROM processes WHERE domain_id = ? AND template_id IS NOT NULL
    AND published_version IS NULL AND uninstalled_at IS NULL ORDER BY updated_at DESC`)
    .all(id) as { id: string; draft: string }[]).filter((item) => !editable.has(item.id)) : [];
  return { ...module, canManage: canManageDomain(actor, id),
    tools: tools.filter((item) => isMember || !(item.id.startsWith("finance-") ||
      item.id === "action-tracker" || item.id === "document-review" || item.id === "document-registry")).map((item) => ({ ...item })),
    objects: objects.filter((item) => isMember || !(item.id.startsWith("finance-") ||
      ["team-actions", "review-documents", "contracts", "obligations"].includes(item.id))).map((item) => ({ ...item })),
    apps: [...apps, ...templateDrafts.map((item) => ({ id: item.id,
      name: (JSON.parse(item.draft) as { name: string }).name, purpose: "", version: null, canEdit: false, dirty: false }))],
    agents: isMember ? agents : [] };
}

export function modulePlacements(actor: Actor) {
  const modules = listModules(actor);
  const tools = db().prepare("SELECT domain_id, tool_id FROM module_tools")
    .all() as { domain_id: string; tool_id: string }[];
  const objects = db().prepare("SELECT domain_id, object_id FROM module_objects")
    .all() as { domain_id: string; object_id: string }[];
  return modules.map((module) => ({ ...module,
    toolIds: tools.filter((row) => row.domain_id === module.id).map((row) => row.tool_id),
    objectIds: objects.filter((row) => row.domain_id === module.id).map((row) => row.object_id) }));
}

export function saveSetupProposal(actor: Actor, input: {
  templateId: string; suggestedDomainId: string | null; suggestedDomainName: string | null;
  reason: string; question: string;
}) {
  if (actor.role !== "function_owner" && !listDomains().some((domain) => canManageDomain(actor, domain.id)))
    throw new WorkflowError("Only a department admin can request a setup proposal.", 403);
  if (!workspaceTemplate(input.templateId)) throw new WorkflowError("Choose a supported template.");
  const id = randomUUID();
  db().prepare(`INSERT INTO setup_proposals
    (id, actor_id, template_id, suggested_domain_id, suggested_domain_name, reason, question, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`)
    .run(id, actor.id, input.templateId,
      input.suggestedDomainId && moduleRow(input.suggestedDomainId) ? input.suggestedDomainId : null,
      input.suggestedDomainName, input.reason, input.question, new Date().toISOString());
  return id;
}

const approvalSchema = z.object({
  templateId: z.string().min(1).max(80), domainId: z.uuid().nullable(),
  newDomainName: z.string().trim().max(60), proposalId: z.uuid().nullable(),
});

export function approveWorkspaceTemplate(actor: Actor, raw: z.input<typeof approvalSchema>) {
  const parsed = approvalSchema.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose a template and department.");
  const input = parsed.data;
  const template = workspaceTemplate(input.templateId);
  if (!template) throw new WorkflowError("Choose a supported template.");
  if (Boolean(input.domainId) === Boolean(input.newDomainName))
    throw new WorkflowError("Choose an existing department or name a new one.");
  return transaction(() => {
    let proposal: Proposal | undefined;
    if (input.proposalId) {
      proposal = db().prepare(`SELECT id, actor_id, template_id, created_at, approved_at
        FROM setup_proposals WHERE id = ?`).get(input.proposalId) as Proposal | undefined;
      if (!proposal || proposal.actor_id !== actor.id || proposal.template_id !== template.id || proposal.approved_at ||
        Date.parse(proposal.created_at) < Date.now() - 60 * 60 * 1000)
        throw new WorkflowError("That AI proposal is no longer available. Review a new suggestion or use manual setup.", 409);
    }
    let domainId = input.domainId;
    if (domainId) {
      if (!moduleRow(domainId) || !canManageDomain(actor, domainId)) throw unavailable();
    } else {
      if (actor.role !== "function_owner") throw new WorkflowError("Only the HR function owner can create a department.", 403);
      if (input.newDomainName.length < 2) throw new WorkflowError("Enter a department name of 2 to 60 characters.");
      if (db().prepare("SELECT 1 FROM domains WHERE name = ? COLLATE NOCASE").get(input.newDomainName))
        throw new WorkflowError("That department already exists. Choose it from the list.", 409);
      domainId = randomUUID();
      const at = new Date().toISOString();
      db().prepare("INSERT INTO domains (id, name, created_by, created_at) VALUES (?, ?, ?, ?)")
        .run(domainId, input.newDomainName, actor.id, at);
      db().prepare(`INSERT INTO domain_memberships
        (domain_id, user_id, role, can_organize_apps, assigned_by, assigned_at)
        VALUES (?, ?, 'admin', 1, ?, ?)`).run(domainId, actor.id, actor.id, at);
    }
    if (template.toolIds.some((toolId) => !db().prepare(`SELECT 1 FROM tool_object_links
      WHERE tool_id = ? AND object_id IN (${template.objectIds.map(() => "?").join(",")})`)
      .get(toolId, ...template.objectIds))) throw new WorkflowError("The template's tools and objects are unavailable.", 409);
    const at = new Date().toISOString();
    let changed = false;
    for (const objectId of template.objectIds) changed = db().prepare(`INSERT INTO module_objects
      (domain_id, object_id, added_by, added_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(domain_id, object_id) DO NOTHING`).run(domainId, objectId, actor.id, at).changes > 0 || changed;
    for (const toolId of template.toolIds) changed = db().prepare(`INSERT INTO module_tools
      (domain_id, tool_id, added_by, added_at) VALUES (?, ?, ?, ?)
      ON CONFLICT(domain_id, tool_id) DO NOTHING`).run(domainId, toolId, actor.id, at).changes > 0 || changed;
    if (input.proposalId) db().prepare(`UPDATE setup_proposals SET approved_at = ?, applied_domain_id = ? WHERE id = ?`)
      .run(at, domainId, input.proposalId);
    if (changed) db().prepare(`INSERT INTO setup_events
      (template_id, domain_id, approved_by, proposal_id, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(template.id, domainId, actor.id, input.proposalId, at);
    return { domainId, changed };
  });
}

export function setModulePlacement(actor: Actor, input: {
  domainId: string; kind: "tool" | "object"; resourceId: string; placed: boolean;
}) {
  if (!z.uuid().safeParse(input.domainId).success) throw new WorkflowError("Choose a valid department.");
  return transaction(() => {
    if (!moduleRow(input.domainId) || !canManageDomain(actor, input.domainId)) throw unavailable();
    if (input.kind === "tool" && input.resourceId === "organisation-chart") {
      if (input.placed) {
        const template = workspaceTemplate("organisation-chart")!;
        const at = new Date().toISOString();
        db().prepare(`INSERT INTO module_objects VALUES (?, ?, ?, ?)
          ON CONFLICT(domain_id, object_id) DO NOTHING`).run(input.domainId, template.objectId, actor.id, at);
        return db().prepare(`INSERT INTO module_tools VALUES (?, ?, ?, ?)
          ON CONFLICT(domain_id, tool_id) DO NOTHING`).run(input.domainId, template.toolId, actor.id, at).changes > 0;
      }
      if (db().prepare(`SELECT 1 FROM agent_tool_links l JOIN agent_definitions a ON a.id = l.agent_id
        WHERE a.domain_id = ? AND l.tool_id = ?`).get(input.domainId, input.resourceId))
        throw new WorkflowError("Detach this tool from agents before removing it from the department.");
      return db().prepare("DELETE FROM module_tools WHERE domain_id = ? AND tool_id = ?")
        .run(input.domainId, input.resourceId).changes > 0;
    }
    if (input.kind === "object" && input.resourceId === "employees") {
      if (input.placed) return db().prepare(`INSERT INTO module_objects VALUES (?, ?, ?, ?)
        ON CONFLICT(domain_id, object_id) DO NOTHING`)
        .run(input.domainId, input.resourceId, actor.id, new Date().toISOString()).changes > 0;
      if (db().prepare(`SELECT 1 FROM module_tools mt JOIN tool_object_links link ON link.tool_id = mt.tool_id
        WHERE mt.domain_id = ? AND link.object_id = ?`).get(input.domainId, input.resourceId))
        throw new WorkflowError("Remove the linked tool before removing this object from the department.");
      if (db().prepare(`SELECT 1 FROM agent_object_links l JOIN agent_definitions a ON a.id = l.agent_id
        WHERE a.domain_id = ? AND l.object_id = ?`).get(input.domainId, input.resourceId))
        throw new WorkflowError("Detach this object from agents before removing it from the department.");
      return db().prepare("DELETE FROM module_objects WHERE domain_id = ? AND object_id = ?")
        .run(input.domainId, input.resourceId).changes > 0;
    }
    throw new WorkflowError("Choose a supported tool or object.");
  });
}
