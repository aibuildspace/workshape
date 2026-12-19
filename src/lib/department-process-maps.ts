import { randomUUID } from "node:crypto";
import type { Actor } from "./accounts";
import { db, transaction } from "./db";
import { departmentMapSchema } from "./department-map-schema";
import { canManageDomain, canReadDomain, WorkflowError } from "./workflow";
import { writeMapFiles } from "./map-files";
import { mapMarkdown, mapOrder, type MapFile } from "./map-markdown";
import { agentObjectLinks, departmentLibraryLinks } from "./department-library";
import { draftSchema, processTitle, ruleLabel } from "./process";
import { lifecycleToolDefaults, toolManifest } from "./tool-manifests";
import { activeMapAgents } from "./agents";
import { mapReviewIssues } from "./department-map-review";

export { aiDepartmentMapSchema, departmentMapSchema, type DepartmentMap } from "./department-map-schema";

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

const appReference = (id: string, version: number) => `app:${id}:v${version}`;

// Link to the current saved map that members actually open. A published
// form alone grants no map access. Never infer a step from a similar title.
export function requestFormMaps(actor: Actor, processId: string, version: number) {
  const app = db().prepare(`SELECT domain_id AS domainId FROM processes WHERE id = ?
    AND published_version = ? AND uninstalled_at IS NULL`).get(processId, version) as { domainId: string | null } | undefined;
  if (!app?.domainId || !canReadDomain(actor, app.domainId)) return [];
  const source = appReference(processId, version);
  const rows = db().prepare(`SELECT id, draft, revision, approved_revision FROM department_flow_maps
    WHERE domain_id = ? AND json_valid(draft) AND EXISTS (
      SELECT 1 FROM json_each(draft, '$.steps') step, json_each(step.value, '$.sourceIds') link WHERE link.value = ?
    ) ORDER BY updated_at DESC, id`).all(app.domainId, source) as Pick<MapRow, "id" | "draft" | "revision" | "approved_revision">[];
  return rows.flatMap((row) => {
    // An unreadable map must not block a published request form.
    const parsed = departmentMapSchema.safeParse(JSON.parse(row.draft));
    if (!parsed.success) return [];
    const map = parsed.data;
    const { boxes, visited } = mapOrder(map);
    const steps = [...visited].flatMap((id, index) => {
      const step = boxes.get(id)!;
      return step.sourceIds.includes(source) ? [{ id, number: index + 1, label: step.label }] : [];
    });
    return { id: row.id, name: map.name, draft: row.revision !== row.approved_revision,
      href: `/modules/${app.domainId}/maps/${row.id}`, steps };
  });
}

// Only send the published intake contract and installed tool capabilities.
// Record values, user assignments, implementation details and skill prompts stay local.
function formContext(definition: string) {
  const parsed = draftSchema.safeParse(JSON.parse(definition));
  if (!parsed.success) return;
  const form = parsed.data;
  return {
    fields: form.fields.map(({ label, required }) => ({ label, required })),
    routing: form.escalation ? "Manager review, then HR after manager approval if " + ruleLabel(form) : ruleLabel(form),
  };
}

function toolContext(id: string) {
  const tool = toolManifest(id);
  if (!tool) return;
  const workflow = tool.workflow;
  return {
    roles: Object.values(tool.roles).map(({ name }) => name),
    forms: Object.values(tool.forms).map(({ title }) => title),
    ...("stages" in workflow ? {
      stages: Object.values(workflow.stages),
      reviewRequiredFor: workflow.review_required_for.map((key) => workflow.stages[key]),
      terminalStages: workflow.terminal_stages.map((key) => workflow.stages[key]),
    } : { summary: workflow.summary, states: Object.values(workflow.states) }),
    ...(id === "employee-lifecycle" ? { starterChecklists: lifecycleToolDefaults.starter_checklists } : {}),
  };
}

type SourceUse = "context" | "assistant" | "editor" | "files";
export function mapSources(actor: Actor, domainId: string, use: SourceUse = "context") {
  const department = domain(actor, domainId);
  // Keep the model's catalog bounded. Linked forms remain navigable even
  // when more than 30 other forms have been published in the department.
  const limit = use === "context" || use === "assistant" ? 30 : -1;
  const apps = db().prepare(`SELECT p.id, p.published_version AS version,
      CASE WHEN ? THEN v.definition END AS definition,
      json_extract(v.definition, '$.name') AS name, json_extract(v.definition, '$.purpose') AS purpose
    FROM processes p JOIN process_versions v ON v.process_id = p.id AND v.version = p.published_version
    WHERE p.domain_id = ? AND p.uninstalled_at IS NULL ORDER BY p.updated_at DESC LIMIT ?`)
    .all(Number(use === "assistant"), domainId, limit) as { id: string; version: number; name: string; purpose: string; definition: string | null }[];
  const tools = db().prepare(`SELECT t.id, t.name, t.description FROM module_tools m
    JOIN tools t ON t.id = m.tool_id WHERE m.domain_id = ? ORDER BY t.name LIMIT ?`)
    .all(domainId, limit) as { id: string; name: string; description: string }[];
  const objects = db().prepare(`SELECT o.id, o.name, o.description FROM module_objects m
    JOIN objects o ON o.id = m.object_id WHERE m.domain_id = ? ORDER BY o.name LIMIT ?`)
    .all(domainId, limit) as { id: string; name: string; description: string }[];
  const links = use === "editor" ? departmentLibraryLinks(actor, domainId) : null;
  function resource(item: typeof tools[number], kind: "Tool" | "Object") {
    const id = `${kind.toLowerCase()}:${item.id}`;
    const source = { id, kind, name: item.name, description: item.description,
      ...(use === "assistant" && kind === "Tool" ? { workflow: toolContext(item.id) } : {}) };
    if (!links) return source;
    const agents = kind === "Object" ? agentObjectLinks(actor, domainId, item.id) : [];
    const href = links.get(id) ?? (agents.length === 1 ? agents[0].href :
      agents.length ? `/modules/${domainId}?view=library&q=${encodeURIComponent(item.name)}` : undefined);
    return { ...source, href };
  }
  return {
    department: { name: department.name, description: department.description },
    sources: [
      ...apps.map((app) => ({
        id: appReference(app.id, app.version), kind: "Published app",
        name: use === "context" ? app.name : processTitle(app.name), description: app.purpose,
        ...(app.definition ? { intake: formContext(app.definition) } : {}),
        ...(links ? { href: `/processes/${app.id}/request` } : {}),
      })),
      ...tools.map((item) => resource(item, "Tool")),
      ...objects.map((item) => resource(item, "Object")),
      ...activeMapAgents(actor, domainId, limit).map(({ id, name, description, input, output }) => ({
        id: `agent:${id}`, kind: "Agent", name, description,
        ...(use === "assistant" ? { input, output } : {}),
        ...(links ? { href: `/agents/${id}` } : {}),
      })),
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

export function readDepartmentMap(actor: Actor, domainId: string, mapId: string, use: SourceUse = "context") {
  const context = mapSources(actor, domainId, use);
  const row = mapRow(domainId, mapId);
  if (!row) throw new WorkflowError("This process map is unavailable or you do not have access.", 404);
  return { ...context, id: row.id, map: departmentMapSchema.parse(JSON.parse(row.draft)),
    revision: row.revision, approvedVersion: row.approved_version,
    approvedRevision: row.approved_revision, canApprove: canManageDomain(actor, domainId) };
}

export function newDepartmentMap(actor: Actor, domainId: string, use: SourceUse = "context") {
  const context = mapSources(actor, domainId, use);
  return { ...context, id: null, map: null, revision: 0, approvedVersion: null,
    approvedRevision: null, canApprove: canManageDomain(actor, domainId) };
}

export function saveDepartmentMap(actor: Actor, domainId: string, mapId: string | null, expectedRevision: number, raw: unknown) {
  const parsed = departmentMapSchema.safeParse(raw);
  if (!parsed.success) throw new WorkflowError(parsed.error.issues[0]?.message ?? "Review the process map.");
  return transaction(() => {
    const context = mapSources(actor, domainId, "files");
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
    const mirror = (id: string, revision: number) => {
      try { writeMapFiles(id, parsed.data, context.sources); }
      catch { return { id, revision, fileError: "Draft saved. Could not write the Markdown files on the server. Check folder permissions and save again." }; }
      return { id, revision };
    };
    if (row && JSON.stringify(parsed.data) === JSON.stringify(prior)) return mirror(row.id, row.revision);
    const revision = (row?.revision ?? 0) + 1;
    const at = new Date().toISOString();
    const id = row?.id ?? randomUUID();
    if (row) db().prepare(`UPDATE department_flow_maps SET draft = ?, revision = ?, updated_by = ?, updated_at = ?
      WHERE id = ?`).run(JSON.stringify(parsed.data), revision, actor.id, at, id);
    else db().prepare(`INSERT INTO department_flow_maps
      (id, domain_id, draft, revision, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?)`)
      .run(id, domainId, JSON.stringify(parsed.data), revision, actor.id, at);
    return mirror(id, revision);
  });
}

export function downloadMapFile(actor: Actor, domainId: string, mapId: string, revision: number, name: MapFile) {
  const detail = readDepartmentMap(actor, domainId, mapId, "files");
  if (detail.revision !== revision) throw new WorkflowError("The map changed. Reload it to download the latest draft.", 409);
  return mapMarkdown(detail.map, detail.sources)[name];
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
