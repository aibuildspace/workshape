import { z } from "zod";
import type { Actor } from "./accounts";
import { db } from "./db";
import { approvedDepartmentMaps, type DepartmentMap } from "./department-process-maps";
import { isLifecycleCoordinator } from "./hr-lifecycle";
import { managementPrivacyFloor } from "./management-metrics";
import { recruitmentStages } from "./recruitment-fields";
import { recruitmentAccessRole } from "./tool-roles";
import { domainGrant, WorkflowError } from "./workflow";

export const resourceGaps = z.array(z.object({
  stepId: z.string().min(1).max(40), need: z.string().trim().min(2).max(140),
}).strict()).max(10);
export const resourceMatches = z.object({
  links: z.array(z.object({
    stepId: z.string().min(1).max(40), sourceIds: z.array(z.string().min(1).max(100)).max(5),
  }).strict()).max(30),
  gaps: resourceGaps,
}).strict();

type Observation = { sourceId: string; activity: string };
export type MapDiscovery = {
  references: { name: string; version: number }[];
  observations: Observation[];
  gaps: z.infer<typeof resourceGaps>;
};

// Only return fixed workflow labels observed on multiple distinct records.
// Values, actors, timestamps, record identifiers and exact counts stay local.
function observedActivity(actor: Actor, domainId: string, known: Set<string>) {
  const grant = domainGrant(actor, domainId);
  if (!grant) throw new WorkflowError("Department unavailable.", 404);
  const result: Observation[] = [];
  const role = known.has("tool:recruitment") && recruitmentAccessRole(actor, domainId);
  if (role === "administrator" || role === "recruiter") {
    const stages = db().prepare(`SELECT e.stage FROM recruitment_candidate_events e
      JOIN recruitment_candidates c ON c.id = e.candidate_id WHERE c.domain_id = ?
      GROUP BY e.stage HAVING COUNT(DISTINCT c.id) >= ?`).all(domainId, managementPrivacyFloor);
    for (const [key, label] of Object.entries(recruitmentStages)) {
      if (stages.some(({ stage }) => stage === key)) result.push({ sourceId: "tool:recruitment", activity: label });
    }
  }
  if (known.has("tool:employee-lifecycle") && isLifecycleCoordinator(actor, grant)) {
    const phases = db().prepare(`SELECT p.kind, CASE WHEN t.due_date < p.target_date THEN 'before'
      WHEN t.due_date = p.target_date THEN 'on' ELSE 'after' END AS phase
      FROM hr_lifecycle_plans p JOIN hr_lifecycle_tasks t ON t.plan_id = p.id
      JOIN module_tools m ON m.domain_id = p.domain_id AND m.tool_id = 'employee-lifecycle'
      WHERE p.domain_id = ? AND p.status = 'completed' AND t.completed_at IS NOT NULL
      GROUP BY p.kind, phase HAVING COUNT(DISTINCT p.id) >= ?`).all(domainId, managementPrivacyFloor);
    for (const { kind, phase } of phases) {
      const activity = kind === "onboarding" ? "Onboarding tasks due " + phase + " the start date" :
        "Offboarding tasks due " + phase + " the end date";
      result.push({ sourceId: "tool:employee-lifecycle", activity });
    }
  }
  // Match the management scope in listManagedProcesses, narrowed to each
  // installed form's current published version in this department.
  if ((actor.role === "function_owner" || actor.role === "hr") && [...known].some((id) => id.startsWith("app:"))) {
    const paths = db().prepare(`SELECT p.id, p.published_version AS version, e.kind FROM processes p
      JOIN cases c ON c.process_id = p.id AND c.version = p.published_version
      JOIN case_events e ON e.case_id = c.id WHERE p.domain_id = ? AND p.uninstalled_at IS NULL
      AND (? = 'function_owner' OR p.owner_id = ?)
      AND e.kind IN ('Information requested', 'Manager approved and sent to HR', 'Work started', 'Resolved', 'Approved', 'Declined')
      GROUP BY p.id, e.kind HAVING COUNT(DISTINCT c.id) >= ?`)
      .all(domainId, actor.role, actor.id, managementPrivacyFloor);
    for (const { id, version, kind } of paths) {
      const sourceId = `app:${id}:v${version}`;
      if (known.has(sourceId)) result.push({ sourceId, activity: String(kind) });
    }
  }
  return result;
}

function terms(text: string) {
  return new Set((text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) ?? []).filter((word) =>
    !/^(?:the|this|and|for|with|from|new|process|map|workflow|please|complete|draft|create|improve|step|resources|link|find)$/.test(word)));
}

export function discoverMapContext(actor: Actor, domainId: string, exclude: string | null, brief: string,
  current: DepartmentMap | null, sources: { id: string; name: string; description: string }[]) {
  const known = new Set(sources.map(({ id }) => id));
  const query = terms([brief, current?.name, current?.purpose, ...(current?.steps.map((step) => step.label) ?? [])].join(" "));
  const linked = new Set(current?.steps.flatMap((step) => step.sourceIds));
  const overlap = (text: string) => [...terms(text)].filter((word) => query.has(word)).length;
  const approvedMaps = approvedDepartmentMaps(actor, domainId)
    .filter(({ id }) => id !== exclude)
    .map(({ version, map }) => {
      const shared = map.steps.some((step) => step.sourceIds.some((id) => known.has(id) && linked.has(id)));
      const score = 3 * overlap(map.name) + overlap(map.purpose) + overlap(map.steps.map((s) => s.label).join(" ")) + (shared ? 3 : 0);
      return { version, map, score };
    })
    .filter(({ score }) => score > 0).sort((a, b) => b.score - a.score).slice(0, 3)
    .map(({ version, map }) => ({ version, name: map.name, purpose: map.purpose,
      steps: map.steps.map(({ id, kind, label, sourceIds }) => ({ id, kind, label, sourceIds: sourceIds.filter((id) => known.has(id)) })),
      connections: map.connections }));
  // Only look for activity for resources relevant to this request. Include
  // common wording for HR briefs that don't explicitly name either tool.
  const relevant = new Set(sources.filter(({ id, name, description }) =>
    linked.has(id) || overlap(name + " " + description) ||
    (id === "tool:recruitment" && overlap("hire hiring recruit candidate interview")) ||
    (id === "tool:employee-lifecycle" && overlap("hire hiring onboard offboard"))
  ).map(({ id }) => id));
  return { approvedMaps, observations: observedActivity(actor, domainId, relevant) };
}

// A resource-only request can add links, never remove manual choices or
// rewrite the user's process. Merge by stable step ID, not model ordering.
export function linkMapResources(map: DepartmentMap, links: z.infer<typeof resourceMatches>["links"], known: Set<string>): DepartmentMap {
  return { ...map, steps: map.steps.map((step) => {
    const additions = links.filter(({ stepId }) => stepId === step.id).flatMap(({ sourceIds }) => sourceIds)
      .filter((id) => known.has(id) && !step.sourceIds.includes(id));
    return { ...step, sourceIds: [...step.sourceIds, ...new Set(additions)].slice(0, 5) };
  }) };
}

export function discoveryReport(map: DepartmentMap, context: ReturnType<typeof discoverMapContext>,
  gaps: MapDiscovery["gaps"]): MapDiscovery {
  const linked = new Set(map.steps.flatMap((step) => step.sourceIds));
  const steps = new Set(map.steps.map(({ id }) => id));
  return {
    references: context.approvedMaps.map(({ name, version }) => ({ name, version })),
    observations: context.observations.filter(({ sourceId }) => linked.has(sourceId)),
    gaps: gaps.filter(({ stepId }) => steps.delete(stepId)),
  };
}
