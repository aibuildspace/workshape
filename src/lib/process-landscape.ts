import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { departmentMapSchema } from "./department-process-maps";
import { canManageDomain, listManagedDomains, WorkflowError } from "./workflow";

const linkInput = z.object({
  sourceMapId: z.uuid(), targetMapId: z.uuid(),
  label: z.string().trim().min(2).max(100),
}).strict();

type MapRow = { id: string; domainId: string; domainName: string; draft: string;
  approvedVersion: number | null; updatedAt: string };
type LinkRow = { id: string; sourceMapId: string; targetMapId: string; label: string };

export function mapDepartments(actor: Actor) {
  const departmentRows = db().prepare(`SELECT d.id, d.name FROM domains d
    WHERE ? = 'function_owner' OR EXISTS (SELECT 1 FROM domain_memberships dm
      WHERE dm.domain_id = d.id AND dm.user_id = ?)
    ORDER BY d.name COLLATE NOCASE`).all(actor.role, actor.id) as { id: string; name: string }[];
  return departmentRows.map((row) => ({ id: row.id, name: row.name }));
}

function visibleMaps(actor: Actor) {
  const departments = mapDepartments(actor);
  const rows = db().prepare(`SELECT m.id, m.domain_id AS domainId, d.name AS domainName,
    m.draft, m.approved_version AS approvedVersion, m.updated_at AS updatedAt
    FROM department_flow_maps m JOIN domains d ON d.id = m.domain_id
    WHERE ? = 'function_owner' OR EXISTS (SELECT 1 FROM domain_memberships dm
      WHERE dm.domain_id = m.domain_id AND dm.user_id = ?)
    ORDER BY d.name COLLATE NOCASE, m.updated_at DESC, m.id`).all(actor.role, actor.id) as MapRow[];
  const maps = rows.map((row) => {
    const draft = departmentMapSchema.parse(JSON.parse(row.draft));
    return { id: row.id, domainId: row.domainId, domainName: row.domainName,
      name: draft.name, purpose: draft.purpose, approvedVersion: row.approvedVersion,
      updatedAt: row.updatedAt };
  });
  return { departments, maps };
}

export function mapDirectory(actor: Actor) {
  const { departments, maps } = visibleMaps(actor);
  return { departments, maps: maps.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map(({ id, domainId, name, purpose }) => ({ id, domainId, name, purpose })) };
}

export function processLandscape(actor: Actor) {
  const { departments, maps: entries } = visibleMaps(actor);
  const managed = new Set(listManagedDomains(actor).map((dept) => dept.id));
  const maps = entries.map((map) => ({ ...map, canLink: managed.has(map.domainId) }));
  const visible = new Set(maps.map((map) => map.id));
  const links = (db().prepare(`SELECT id, source_map_id AS sourceMapId,
    target_map_id AS targetMapId, label FROM department_map_links ORDER BY updated_at DESC, id`)
    .all() as LinkRow[]).filter((link) => visible.has(link.sourceMapId) && visible.has(link.targetMapId))
    .map((link) => ({ id: link.id, sourceMapId: link.sourceMapId, targetMapId: link.targetMapId, label: link.label }));
  return { departments, maps, links };
}

export function saveProcessLandscapeLink(actor: Actor, raw: unknown) {
  const parsed = linkInput.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Choose two processes and enter a handoff label.");
  const { sourceMapId, targetMapId, label } = parsed.data;
  return transaction(() => {
    const { maps } = processLandscape(actor);
    const source = maps.find((map) => map.id === sourceMapId);
    const target = maps.find((map) => map.id === targetMapId);
    if (!source || !target) throw new WorkflowError("A process is unavailable or you do not have access.", 404);
    if (!source.canLink) throw new WorkflowError("A source department admin must manage this handoff.", 403);
    if (source.domainId === target.domainId)
      throw new WorkflowError("Choose a process in another department.");
    const id = randomUUID();
    db().prepare(`INSERT INTO department_map_links
      (id, source_map_id, target_map_id, label, updated_by, updated_at)
      VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(source_map_id, target_map_id)
      DO UPDATE SET label = excluded.label, updated_by = excluded.updated_by, updated_at = excluded.updated_at`)
      .run(id, sourceMapId, targetMapId, label, actor.id, new Date().toISOString());
    return { sourceMapId, targetMapId, label };
  });
}

export function removeProcessLandscapeLink(actor: Actor, rawId: unknown) {
  const parsedId = z.uuid().safeParse(rawId);
  if (!parsedId.success) throw new WorkflowError("Choose a valid handoff.");
  return transaction(() => {
    const link = db().prepare(`SELECT l.id, m.domain_id AS domainId FROM department_map_links l
      JOIN department_flow_maps m ON m.id = l.source_map_id WHERE l.id = ?`)
      .get(parsedId.data) as { id: string; domainId: string } | undefined;
    if (!link) throw new WorkflowError("This handoff is unavailable.", 404);
    if (!processLandscape(actor).maps.some((map) => map.domainId === link.domainId))
      throw new WorkflowError("This handoff is unavailable.", 404);
    if (!canManageDomain(actor, link.domainId))
      throw new WorkflowError("A source department admin must manage this handoff.", 403);
    db().prepare("DELETE FROM department_map_links WHERE id = ?").run(link.id);
    return { removed: true };
  });
}
