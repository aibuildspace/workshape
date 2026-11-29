import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { canManageDomain, WorkflowError } from "./workflow";

const idSchema = z.string().trim().min(1).max(100);
function unavailable() { return new WorkflowError("This resource is unavailable or you do not have access.", 404); }
function department(actor: Actor, domainId: string, manage = false) {
  if (!z.uuid().safeParse(domainId).success || !db().prepare("SELECT 1 FROM domains WHERE id = ?").get(domainId)) throw unavailable();
  if (manage ? !canManageDomain(actor, domainId) : actor.role !== "function_owner" &&
    !db().prepare("SELECT 1 FROM domain_memberships WHERE domain_id = ? AND user_id = ?").get(domainId, actor.id)) throw unavailable();
}
function agent(actor: Actor, agentId: string, manage = false) {
  const row = db().prepare("SELECT id, domain_id AS domainId FROM agent_definitions WHERE id = ?")
    .get(agentId) as { id: string; domainId: string } | undefined;
  if (!row) throw unavailable();
  department(actor, row.domainId, manage);
  return row;
}
function event(actor: Actor, domainId: string, kind: "tool_object" | "agent_object" | "agent_tool",
  sourceId: string, targetId: string, action: "attached" | "detached") {
  db().prepare(`INSERT INTO resource_link_events
    (domain_id, actor_id, link_kind, source_id, target_id, action, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(domainId, actor.id, kind, sourceId, targetId, action, new Date().toISOString());
}
function placed(domainId: string, kind: "tool" | "object", resourceId: string) {
  const table = kind === "tool" ? "module_tools" : "module_objects";
  const column = kind === "tool" ? "tool_id" : "object_id";
  return Boolean(db().prepare(`SELECT 1 FROM ${table} WHERE domain_id = ? AND ${column} = ?`).get(domainId, resourceId));
}
function coreLink(toolId: string, objectId: string) {
  return Boolean(db().prepare("SELECT 1 FROM tool_object_links WHERE tool_id = ? AND object_id = ?")
    .get(toolId, objectId));
}
function linkedObjects(domainId: string, toolId: string) {
  return db().prepare(`SELECT object_id AS id FROM tool_object_links WHERE tool_id = ?
    UNION SELECT object_id AS id FROM module_tool_object_links WHERE domain_id = ? AND tool_id = ?`)
    .all(toolId, domainId, toolId) as { id: string }[];
}

export function toolObjectCatalog(actor: Actor, domainId: string) {
  department(actor, domainId, true);
  const tools = db().prepare(`SELECT t.id, t.name FROM module_tools mt JOIN tools t ON t.id = mt.tool_id
    WHERE mt.domain_id = ? ORDER BY t.name`).all(domainId) as { id: string; name: string }[];
  const objects = db().prepare(`SELECT o.id, o.name FROM module_objects mo JOIN objects o ON o.id = mo.object_id
    WHERE mo.domain_id = ? ORDER BY o.name`).all(domainId) as { id: string; name: string }[];
  return { objects: objects.map((item) => ({ ...item })), tools: tools.map((tool) => ({ ...tool,
    objects: objects.filter((object) => linkedObjects(domainId, tool.id).some((link) => link.id === object.id))
      .map((object) => ({ ...object, required: coreLink(tool.id, object.id) })),
  })) };
}

export function setToolObjectLink(actor: Actor, input: { domainId: string; toolId: string; objectId: string; attached: boolean }) {
  department(actor, input.domainId, true);
  if (!idSchema.safeParse(input.toolId).success || !idSchema.safeParse(input.objectId).success ||
    !placed(input.domainId, "tool", input.toolId) || !placed(input.domainId, "object", input.objectId)) throw unavailable();
  if (coreLink(input.toolId, input.objectId)) {
    if (!input.attached) throw new WorkflowError("This object is required by the tool and cannot be detached.");
    return false;
  }
  return transaction(() => {
    const result = input.attached ? db().prepare(`INSERT OR IGNORE INTO module_tool_object_links
      (domain_id, tool_id, object_id, added_by, added_at) VALUES (?, ?, ?, ?, ?)`)
      .run(input.domainId, input.toolId, input.objectId, actor.id, new Date().toISOString()) :
      db().prepare("DELETE FROM module_tool_object_links WHERE domain_id = ? AND tool_id = ? AND object_id = ?")
        .run(input.domainId, input.toolId, input.objectId);
    if (result.changes) event(actor, input.domainId, "tool_object", input.toolId, input.objectId,
      input.attached ? "attached" : "detached");
    return Boolean(result.changes);
  });
}

export function agentResourceCatalog(actor: Actor, agentId: string) {
  const current = agent(actor, agentId);
  const domainId = current.domainId;
  const availableObjects = db().prepare(`SELECT o.id, o.name FROM module_objects mo JOIN objects o ON o.id = mo.object_id
    WHERE mo.domain_id = ? ORDER BY o.name`).all(domainId) as { id: string; name: string }[];
  const availableTools = db().prepare(`SELECT t.id, t.name FROM module_tools mt JOIN tools t ON t.id = mt.tool_id
    WHERE mt.domain_id = ? ORDER BY t.name`).all(domainId) as { id: string; name: string }[];
  const objectLinks = db().prepare(`SELECT l.object_id AS id, o.name, l.role, l.required
    FROM agent_object_links l JOIN objects o ON o.id = l.object_id WHERE l.agent_id = ? ORDER BY l.role, o.name`)
    .all(agentId) as { id: string; name: string; role: "input" | "output" | "reference"; required: number }[];
  const toolLinks = db().prepare(`SELECT l.tool_id AS id, t.name FROM agent_tool_links l
    JOIN tools t ON t.id = l.tool_id WHERE l.agent_id = ? ORDER BY t.name`)
    .all(agentId) as { id: string; name: string }[];
  return { availableObjects: availableObjects.map((item) => ({ ...item })),
    availableTools: availableTools.map((item) => ({ ...item })),
    objects: objectLinks.map((item) => ({ ...item, required: item.required === 1 })),
    tools: toolLinks.map((item) => ({ ...item })) };
}

export function setAgentResourceLink(actor: Actor, input: {
  agentId: string; kind: "object" | "tool"; resourceId: string; attached: boolean;
}) {
  const current = agent(actor, input.agentId, true);
  const domainId = current.domainId;
  if (!idSchema.safeParse(input.resourceId).success ||
    !placed(domainId, input.kind, input.resourceId)) throw unavailable();
  return transaction(() => {
    if (input.kind === "object") {
      const existing = db().prepare("SELECT required FROM agent_object_links WHERE agent_id = ? AND object_id = ?")
        .get(input.agentId, input.resourceId) as { required: number } | undefined;
      if (!input.attached && existing?.required) throw new WorkflowError("This input or output object is required by the agent template.");
      if (!input.attached && db().prepare(`SELECT 1 FROM agent_tool_links atl
        WHERE atl.agent_id = ? AND (EXISTS (SELECT 1 FROM tool_object_links tol
          WHERE tol.tool_id = atl.tool_id AND tol.object_id = ?)
          OR EXISTS (SELECT 1 FROM module_tool_object_links mtol WHERE mtol.domain_id = ?
            AND mtol.tool_id = atl.tool_id AND mtol.object_id = ?))`)
        .get(input.agentId, input.resourceId, domainId, input.resourceId))
        throw new WorkflowError("Detach the linked tool before removing this object from the agent.");
      const result = input.attached ? db().prepare(`INSERT OR IGNORE INTO agent_object_links
        (agent_id, object_id, role, required, added_by, added_at) VALUES (?, ?, 'reference', 0, ?, ?)`)
        .run(input.agentId, input.resourceId, actor.id, new Date().toISOString()) :
        db().prepare("DELETE FROM agent_object_links WHERE agent_id = ? AND object_id = ?")
          .run(input.agentId, input.resourceId);
      if (result.changes) event(actor, domainId, "agent_object", input.agentId, input.resourceId,
        input.attached ? "attached" : "detached");
      return Boolean(result.changes);
    }
    if (input.attached) {
      const linked = linkedObjects(domainId, input.resourceId);
      if (linked.some((object) => !placed(domainId, "object", object.id)))
        throw new WorkflowError("Place the tool's linked objects in this department first.");
      const result = db().prepare(`INSERT OR IGNORE INTO agent_tool_links
        (agent_id, tool_id, added_by, added_at) VALUES (?, ?, ?, ?)`)
        .run(input.agentId, input.resourceId, actor.id, new Date().toISOString());
      for (const object of linked) {
        const added = db().prepare(`INSERT OR IGNORE INTO agent_object_links
          (agent_id, object_id, role, required, added_by, added_at) VALUES (?, ?, 'reference', 0, ?, ?)`)
          .run(input.agentId, object.id, actor.id, new Date().toISOString());
        if (added.changes) event(actor, domainId, "agent_object", input.agentId, object.id, "attached");
      }
      if (result.changes) event(actor, domainId, "agent_tool", input.agentId, input.resourceId, "attached");
      return Boolean(result.changes);
    }
    const result = db().prepare("DELETE FROM agent_tool_links WHERE agent_id = ? AND tool_id = ?")
      .run(input.agentId, input.resourceId);
    if (result.changes) event(actor, domainId, "agent_tool", input.agentId, input.resourceId, "detached");
    return Boolean(result.changes);
  });
}
