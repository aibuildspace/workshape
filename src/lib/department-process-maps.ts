import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { canManageDomain, canReadDomain, WorkflowError } from "./workflow";
import { mapReviewIssues } from "./department-map-review";

const stepId = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/);
const stepSchema = z.object({
  id: stepId,
  kind: z.enum(["start", "action", "decision", "end"]),
  label: z.string().trim().min(2, "Give every box a label of at least 2 characters.").max(100),
  owner: z.string().trim().max(100),
  detail: z.string().trim().max(500),
  sourceIds: z.array(z.string().max(100)).max(5),
  position: z.object({ x: z.number().finite().min(-10000).max(10000),
    y: z.number().finite().min(-10000).max(10000) }).strict().optional(),
}).strict();
const connectionSchema = z.object({
  from: stepId, to: stepId, label: z.string().trim().max(100),
}).strict();

export const departmentMapSchema = z.object({
  name: z.string().trim().min(2, "Give the process a name of at least 2 characters.").max(100),
  purpose: z.string().trim().max(1000),
  steps: z.array(stepSchema).max(30),
  connections: z.array(connectionSchema).max(60),
  questions: z.array(z.string().trim().min(1).max(300)).max(8),
}).strict().superRefine((map, ctx) => {
  const ids = new Set<string>();
  for (const [index, step] of map.steps.entries()) {
    if (ids.has(step.id)) ctx.addIssue({ code: "custom", path: ["steps", index, "id"], message: "Step IDs must be unique." });
    ids.add(step.id);
  }
  const edges = new Set<string>();
  for (const [index, edge] of map.connections.entries()) {
    if (!ids.has(edge.from) || !ids.has(edge.to) || edge.from === edge.to)
      ctx.addIssue({ code: "custom", path: ["connections", index], message: "Connect two different existing steps." });
    const key = `${edge.from}:${edge.to}:${edge.label}`;
    if (edges.has(key)) ctx.addIssue({ code: "custom", path: ["connections", index], message: "This connection already exists." });
    edges.add(key);
  }
});

export const aiDepartmentMapSchema = z.object({
  map: departmentMapSchema,
}).strict();
export type DepartmentMap = z.infer<typeof departmentMapSchema>;

type MapRow = { id: string; domain_id: string; draft: string; revision: number;
  approved_version: number | null; approved_revision: number | null; updated_at: string };

function domain(actor: Actor, domainId: string) {
  const row = db().prepare("SELECT id, name, description FROM domains WHERE id = ?")
    .get(domainId) as { id: string; name: string; description: string } | undefined;
  if (!row || !canReadDomain(actor, domainId)) throw new WorkflowError("This process map is unavailable or you do not have access.", 404);
  return row;
}

function mapRow(domainId: string, mapId: string) {
  return db().prepare(`SELECT id, domain_id, draft, revision, approved_version, approved_revision, updated_at
    FROM department_flow_maps WHERE domain_id = ? AND id = ?`).get(domainId, mapId) as MapRow | undefined;
}

export function mapSources(actor: Actor, domainId: string) {
  const department = domain(actor, domainId);
  const apps = db().prepare(`SELECT p.id, p.published_version AS version, v.definition
    FROM processes p JOIN process_versions v ON v.process_id = p.id AND v.version = p.published_version
    WHERE p.domain_id = ? AND p.uninstalled_at IS NULL ORDER BY p.updated_at DESC LIMIT 30`)
    .all(domainId) as { id: string; version: number; definition: string }[];
  const tools = db().prepare(`SELECT t.id, t.name, t.description FROM module_tools m
    JOIN tools t ON t.id = m.tool_id WHERE m.domain_id = ? ORDER BY t.name LIMIT 30`)
    .all(domainId) as { id: string; name: string; description: string }[];
  const objects = db().prepare(`SELECT o.id, o.name, o.description FROM module_objects m
    JOIN objects o ON o.id = m.object_id WHERE m.domain_id = ? ORDER BY o.name LIMIT 30`)
    .all(domainId) as { id: string; name: string; description: string }[];
  return {
    department: { name: department.name, description: department.description },
    sources: [
      ...apps.map((app) => {
        const definition = JSON.parse(app.definition) as { name: string; purpose: string };
        return { id: `app:${app.id}:v${app.version}`, kind: "Published app", name: definition.name, description: definition.purpose };
      }),
      ...tools.map((tool) => ({ id: `tool:${tool.id}`, kind: "Tool", name: tool.name, description: tool.description })),
      ...objects.map((object) => ({ id: `object:${object.id}`, kind: "Object", name: object.name, description: object.description })),
    ],
  };
}

export function listDepartmentMaps(actor: Actor, domainId: string) {
  domain(actor, domainId);
  const rows = db().prepare(`SELECT id, domain_id, draft, revision, approved_version, approved_revision, updated_at
    FROM department_flow_maps WHERE domain_id = ? ORDER BY updated_at DESC, id`).all(domainId) as MapRow[];
  return rows.map((row) => {
    const map = departmentMapSchema.parse(JSON.parse(row.draft));
    return { id: row.id, name: map.name, purpose: map.purpose, stepCount: map.steps.length,
      approvedVersion: row.approved_version, hasDraftChanges: row.approved_revision !== row.revision,
      updatedAt: row.updated_at };
  });
}

export function readDepartmentMap(actor: Actor, domainId: string, mapId: string) {
  const context = mapSources(actor, domainId);
  const row = mapRow(domainId, mapId);
  if (!row) throw new WorkflowError("This process map is unavailable or you do not have access.", 404);
  return { ...context, id: row.id, map: departmentMapSchema.parse(JSON.parse(row.draft)),
    revision: row.revision, approvedVersion: row.approved_version,
    approvedRevision: row.approved_revision, canApprove: canManageDomain(actor, domainId) };
}

export function newDepartmentMap(actor: Actor, domainId: string) {
  const context = mapSources(actor, domainId);
  return { ...context, id: null, map: null, revision: 0, approvedVersion: null,
    approvedRevision: null, canApprove: canManageDomain(actor, domainId) };
}

export function saveDepartmentMap(actor: Actor, domainId: string, mapId: string | null, expectedRevision: number, raw: unknown) {
  const parsed = departmentMapSchema.safeParse(raw);
  if (!parsed.success) throw new WorkflowError(parsed.error.issues[0]?.message ?? "Review the process map.");
  return transaction(() => {
    const context = mapSources(actor, domainId);
    const row = mapId ? mapRow(domainId, mapId) : undefined;
    if (mapId && !row) throw new WorkflowError("This process map is unavailable or you do not have access.", 404);
    if (!Number.isInteger(expectedRevision) || expectedRevision !== (row?.revision ?? 0))
      throw new WorkflowError("The map changed. Refresh it before saving your changes.", 409);
    const knownSources = new Set(context.sources.map((item) => item.id));
    const prior = row ? departmentMapSchema.parse(JSON.parse(row.draft)) : null;
    for (const step of parsed.data.steps) for (const sourceId of step.sourceIds) {
      if (!knownSources.has(sourceId) && !prior?.steps.some((item) => item.sourceIds.includes(sourceId)))
        throw new WorkflowError("A map source is unavailable. Remove it and try again.", 409);
    }
    if (row && JSON.stringify(parsed.data) === JSON.stringify(prior)) return { id: row.id, revision: row.revision };
    const revision = (row?.revision ?? 0) + 1;
    const at = new Date().toISOString();
    const id = row?.id ?? randomUUID();
    if (row) db().prepare(`UPDATE department_flow_maps SET draft = ?, revision = ?, updated_by = ?, updated_at = ?
      WHERE id = ?`).run(JSON.stringify(parsed.data), revision, actor.id, at, id);
    else db().prepare(`INSERT INTO department_flow_maps
      (id, domain_id, draft, revision, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id, domainId, JSON.stringify(parsed.data), revision, actor.id, at);
    return { id, revision };
  });
}

export function approveDepartmentMap(actor: Actor, domainId: string, mapId: string, expectedRevision: number) {
  return transaction(() => {
    domain(actor, domainId);
    if (!canManageDomain(actor, domainId)) throw new WorkflowError("A department admin must approve the map.", 403);
    const row = mapRow(domainId, mapId);
    if (!row || row.revision !== expectedRevision) throw new WorkflowError("The map changed. Refresh it before approving.", 409);
    const map = departmentMapSchema.parse(JSON.parse(row.draft));
    if (!map.steps.length) throw new WorkflowError("Add at least one step before approving the map.");
    if (map.questions.length) throw new WorkflowError("Resolve the map questions before approving it.");
    const issues = mapReviewIssues(map);
    if (issues.length) throw new WorkflowError(issues[0]);
    if (row.approved_revision === row.revision) return { version: row.approved_version! };
    const version = (row.approved_version ?? 0) + 1;
    db().prepare(`INSERT INTO department_flow_map_versions
      (map_id, version, definition, approved_by, approved_at) VALUES (?, ?, ?, ?, ?)`)
      .run(mapId, version, JSON.stringify(map), actor.id, new Date().toISOString());
    db().prepare("UPDATE department_flow_maps SET approved_version = ?, approved_revision = ? WHERE id = ?")
      .run(version, row.revision, mapId);
    return { version };
  });
}

export function approvedDepartmentMaps(actor: Actor, domainId: string) {
  domain(actor, domainId);
  const rows = db().prepare(`SELECT m.id, m.approved_version AS version, v.definition
    FROM department_flow_maps m JOIN department_flow_map_versions v
      ON v.map_id = m.id AND v.version = m.approved_version
    WHERE m.domain_id = ? ORDER BY v.approved_at DESC LIMIT 10`)
    .all(domainId) as { id: string; version: number; definition: string }[];
  return rows.map((row) => ({ id: row.id, version: row.version,
    map: departmentMapSchema.parse(JSON.parse(row.definition)) }));
}
