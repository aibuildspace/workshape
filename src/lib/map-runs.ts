import { randomUUID } from "node:crypto";
import { z } from "zod";
import { accountById, requestManagerId, type Actor } from "./accounts";
import { db, transaction } from "./db";
import { departmentMapSchema, type DepartmentMap } from "./department-map-schema";
import { mapReviewIssues } from "./department-map-review";
import { mapSources, readDepartmentMap } from "./department-process-maps";
import { organisationChart } from "./organisation";
import { mapOrder } from "./map-layout";
import { canReadDomain, domainSettings, WorkflowError } from "./workflow";

const version = { mapId: z.uuid(), revision: z.number().int().positive() };
const transition = { runId: z.uuid(), sequence: z.number().int().positive() };
export const runCommand = z.discriminatedUnion("action", [
  z.object({ action: z.literal("enable"), ...version }).strict(),
  z.object({ action: z.literal("start"), ...version, requestId: z.uuid(), title: z.string().trim().min(2).max(120),
    assignments: z.array(z.object({ step: z.string().max(40), user: z.uuid(), automatic: z.literal(true).optional() }).strict()).min(1).max(30) }).strict(),
  z.object({ action: z.literal("complete"), ...transition, path: z.number().int().min(0).max(59),
    note: z.string().trim().max(500) }).strict(),
  z.object({ action: z.literal("replace"), ...transition, user: z.uuid() }).strict(),
]);
export type RunCommand = z.infer<typeof runCommand>;

function unavailable(): never {
  throw new WorkflowError("This run or map is unavailable.", 404);
}

function current(actor: Actor) {
  return accountById(actor.id) ?? unavailable();
}

function department(actor: Actor, mapId: string) {
  const row = db().prepare("SELECT domain_id AS id FROM department_flow_maps WHERE id = ?").get(mapId);
  if (!row || !canReadDomain(actor, String(row.id))) unavailable();
  return String(row.id);
}

function members(actor: Actor, domainId: string) {
  const people = domainSettings(actor, domainId).members.map(({ userId, name, role }) => ({ id: userId, name, admin: role === "admin" }));
  if (!people.some(p => p.id === actor.id)) people.unshift({ id: actor.id, name: actor.name, admin: false });
  return people;
}

const ownerKey = (value: string) => value.normalize("NFKC").trim().toLowerCase().replace(/[\s_-]+/g, " ");
type Match = { candidates: string[]; reason: string };

// Resolve roles locally. Only accounts already eligible for manual assignment
// can be suggested. Directory-only records and tool permissions are unrelated.
function assignmentMatches(actor: Actor, people: ReturnType<typeof members>, map: DepartmentMap) {
  const eligible = new Map(people.map(p => [p.id, p]));
  const profiles = organisationChart(actor).people.filter(p => p.kind === "account" && eligible.has(p.id));
  function match(owner: string): Match {
    const key = ownerKey(owner);
    if (!key) return { candidates: [], reason: "No owner specified" };
    if (["run starter", "requester", "requestor"].includes(key))
      return { candidates: [actor.id], reason: "You are starting this run" };
    if (["manager", "my manager", "line manager", "reporting manager", "direct manager", "requester's manager", "requester’s manager"].includes(key)) {
      const manager = requestManagerId(actor);
      return manager && eligible.has(manager)
        ? { candidates: [manager], reason: "Your reporting manager" }
        : { candidates: [], reason: "No eligible reporting manager" };
    }

    const matches = new Map<string, string>();
    for (const person of profiles) {
      if (ownerKey(person.name) === key) matches.set(person.id, "Name");
      else if (ownerKey(person.jobTitle) === key) matches.set(person.id, "Job title");
      else if (person.department && [key, key.replace(/ (team|department)$/, "")].includes(ownerKey(person.department)))
        matches.set(person.id, "Employee department");
      else if (person.role === "hr" && ["hr", "hr reviewer", "human resources", "hr team"].includes(key))
        matches.set(person.id, "HR reviewer");
      else if (person.role === "function_owner" && ["function owner", "hr function owner"].includes(key))
        matches.set(person.id, "Function owner");
      else if (eligible.get(person.id)?.admin && ["department admin", "department administrator"].includes(key))
        matches.set(person.id, "Department admin");
    }
    const candidates = [...matches.keys()];
    return { candidates, reason: candidates.length === 1 ? matches.get(candidates[0])! :
      candidates.length ? String(candidates.length) + " possible matches" : "No matching department member" };
  }
  const result = new Map<string, Match>();
  for (const step of map.steps) {
    if (step.kind === "action" || step.kind === "decision") result.set(step.id, match(step.owner));
  }
  return result;
}

export function runChecks(map: DepartmentMap, available: Set<string>) {
  const blockers = mapReviewIssues(map);
  const warnings: { step: string; message: string }[] = [];
  if (map.questions.length) blockers.push("Resolve the open questions in Review.");
  if (!map.steps.some(step => step.kind === "action" || step.kind === "decision"))
    blockers.push("Add an action or decision between Start and End.");
  for (const step of map.steps) {
    const paths = map.connections.filter(edge => edge.from === step.id);
    if ((step.kind === "start" || step.kind === "action") && paths.length > 1)
      blockers.push(`Give “${step.label}” a single next step. Use a decision for alternative paths.`);
    if (step.kind === "start" && map.steps.some(s => s.id === paths[0]?.to && s.kind === "end"))
      blockers.push("Start must lead to work before the process ends.");
    if ((step.kind === "decision" || step.kind === "action") && !step.owner)
      warnings.push({ step: step.id, message: "No owner role. Assign a person at launch." });
    if (step.sourceIds.some(id => !available.has(id)))
      warnings.push({ step: step.id, message: "A linked resource is unavailable. Verify the link in the map." });
  }
  return { blockers, warnings };
}

function outline(map: DepartmentMap) {
  const { visited, boxes, outgoing } = mapOrder(map);
  return [...visited].map(id => {
    const { kind, label, detail, owner } = boxes.get(id)!;
    return { id, kind, label, detail, owner, paths: outgoing.get(id)!.map(index => {
      const edge = map.connections[index];
      return { index, label: edge.label, next: boxes.get(edge.to)!.label };
    }) };
  });
}

function availableVersion(mapId: string, revision: number) {
  const row = db().prepare(`SELECT u.name, v.enabled_at AS at FROM map_run_versions v
    JOIN users u ON u.id = v.enabled_by WHERE v.map_id = ? AND v.revision = ?`).get(mapId, revision) as
    { name: string; at: string } | undefined;
  return row && { ...row };
}

export function savedRunMap(actor: Actor, mapId: string, expected?: number) {
  const user = current(actor);
  const domainId = department(user, mapId);
  const detail = readDepartmentMap(user, domainId, mapId, "files");
  if (expected !== undefined && expected !== detail.revision)
    throw new WorkflowError("The map changed. Reload and review the new revision.", 409);
  return { ...detail, domainId };
}

// Being a department admin or map author does not grant access to run records.
const involved = "(r.started_by = ? OR EXISTS (SELECT 1 FROM json_each(r.assignments) a WHERE a.value = ?))";

export function runSetup(actor: Actor, mapId: string) {
  const user = current(actor);
  const { domainId, map, revision, sources, department } = savedRunMap(user, mapId);
  const runs = db().prepare(`SELECT r.id, r.title, r.revision, r.current_step AS step, r.assignee, u.name AS person,
    r.updated_at AS updated, v.definition FROM map_runs r JOIN map_run_versions v ON v.map_id=r.map_id AND v.revision=r.revision
    LEFT JOIN users u ON u.id=r.assignee WHERE r.map_id = ? AND ${involved} ORDER BY r.updated_at DESC`)
    .all(mapId, user.id, user.id) as { id: string; title: string; revision: number; step: string; assignee: string | null;
      person: string | null; updated: string; definition: string }[];
  const enabled = availableVersion(mapId, revision);
  const people = enabled ? members(user, domainId) : [];
  const matches = enabled ? assignmentMatches(user, people, map) : undefined;
  return { mapId, domainId, department: department.name, name: map.name, purpose: map.purpose, revision,
    steps: outline(map).map(step => ({ ...step, match: matches?.get(step.id) })),
    ...runChecks(map, new Set(sources.map(s => s.id))), enabled, canEnable: user.role === "function_owner",
    people: people.map(({ id, name }) => ({ id, name })), actorId: user.id,
    runs: runs.map(({ definition, assignee, ...run }) => ({ ...run, done: !assignee, mine: assignee === user.id,
      step: departmentMapSchema.parse(JSON.parse(definition)).steps.find(s => s.id === run.step)!.label })) };
}

type Run = { id: string; title: string; mapId: string; domainId: string; revision: number; step: string;
  startedBy: string; sequence: number; assignee: string | null; definition: string; assignments: string };

function participant(actor: Actor, runId: string) {
  const run = db().prepare(`SELECT r.id, r.title, r.map_id AS mapId, m.domain_id AS domainId, r.revision,
    r.current_step AS step, r.started_by AS startedBy, r.sequence, r.assignee, v.definition, r.assignments
    FROM map_runs r JOIN department_flow_maps m ON m.id=r.map_id
    JOIN map_run_versions v ON v.map_id=r.map_id AND v.revision=r.revision
    WHERE r.id=? AND ${involved}`).get(runId, actor.id, actor.id) as Run | undefined;
  if (!run || !canReadDomain(actor, run.domainId)) unavailable();
  const map = departmentMapSchema.parse(JSON.parse(run.definition));
  const assignments: Record<string, string> = JSON.parse(run.assignments);
  const person = run.assignee && accountById(run.assignee);
  const blocked = !!run.assignee && (!person || !canReadDomain(person, run.domainId));
  return { run, map, assignments, blocked };
}

export function readMapRun(actor: Actor, runId: string) {
  const user = current(actor);
  const { run, map, assignments, blocked } = participant(user, runId);
  const events = db().prepare(`SELECT e.step, e.action, e.note, e.happened_at AS at, u.name AS actor
    FROM map_run_events e JOIN users u ON u.id=e.actor_id WHERE run_id=? ORDER BY e.sequence`)
    .all(runId) as { step: string; action: string; actor: string; note: string; at: string }[];
  const { sources } = mapSources(user, run.domainId, "editor");
  const step = map.steps.find(s => s.id === run.step)!;
  const resources = step.sourceIds.flatMap(id => {
    const source = sources.find(s => s.id === id);
    return source ? [{ id, name: source.name, kind: source.kind, href: "href" in source ? source.href : undefined }] : [];
  });
  return { id: run.id, title: run.title, revision: run.revision, mapId: run.mapId, name: map.name,
    step: run.step, sequence: run.sequence, events: events.map(e => ({ ...e })), resources, done: !run.assignee, mine: run.assignee === user.id, blocked,
    substitutes: blocked && run.startedBy === user.id ? members(user, run.domainId).map(({ id, name }) => ({ id, name })) : [],
    steps: outline(map).map(s => ({ ...s, person: Object.hasOwn(assignments, s.id) ? accountById(assignments[s.id])?.name : undefined })) };
}

export function assignedMapRuns(actor: Actor) {
  const user = current(actor);
  const rows = db().prepare(`SELECT r.id, r.title, r.updated_at AS since, r.current_step AS step, m.domain_id AS domainId, v.definition
    FROM map_runs r JOIN department_flow_maps m ON m.id=r.map_id
    JOIN map_run_versions v ON v.map_id=r.map_id AND v.revision=r.revision
    WHERE r.assignee=?`).all(user.id) as { id: string; title: string; since: string; step: string; domainId: string; definition: string }[];
  return rows.filter(r => canReadDomain(user, r.domainId)).map(({ definition, ...row }) => {
    const map = departmentMapSchema.parse(JSON.parse(definition));
    return { ...row, step: map.steps.find(s => s.id === row.step)!.label, process: map.name };
  });
}

function event(id: string, sequence: number, actor: Actor, step: string, action: string, note: string, at: string) {
  db().prepare(`INSERT INTO map_run_events (run_id,sequence,actor_id,step,action,note,happened_at)
    VALUES (?,?,?,?,?,?,?)`).run(id, sequence, actor.id, step, action, note, at);
}

export function changeMapRun(actor: Actor, raw: unknown) {
  const parsed = runCommand.safeParse(raw);
  if (!parsed.success) throw new WorkflowError("Check the run name, assignments and selected action.");
  const input = parsed.data;
  return transaction(() => {
    const user = current(actor);
    const at = new Date().toISOString();
    if (input.action === "enable" || input.action === "start") {
      const { mapId, revision } = input;
      if (input.action === "start") {
        const prior = db().prepare("SELECT id, map_id, revision FROM map_runs WHERE started_by=? AND request_id=?")
          .get(user.id, input.requestId);
        if (prior) {
          if (prior.map_id !== mapId || prior.revision !== revision) throw new WorkflowError("Start a separate run with a new request.", 409);
          participant(user, String(prior.id));
          return { id: String(prior.id) };
        }
      }
      const { map, domainId, sources } = savedRunMap(user, mapId, revision);
      const { blockers } = runChecks(map, new Set(sources.map(s => s.id)));
      if (blockers.length) throw new WorkflowError(blockers[0]);
      if (input.action === "enable") {
        if (user.role !== "function_owner") throw new WorkflowError("Only a function owner can enable runs.", 403);
        db().prepare(`INSERT INTO map_run_versions (map_id,revision,definition,enabled_by,enabled_at)
          VALUES (?,?,?,?,?) ON CONFLICT(map_id,revision) DO NOTHING`).run(mapId, revision, JSON.stringify(map), user.id, at);
        return { id: mapId };
      }
      if (!availableVersion(mapId, revision)) throw new WorkflowError("A function owner must enable this revision first.", 409);
      const people = members(user, domainId);
      const eligible = new Set(people.map(p => p.id));
      const work = map.steps.filter(s => s.kind === "action" || s.kind === "decision");
      const assignments = new Map(input.assignments.map(a => [a.step, a.user]));
      if (work.length !== input.assignments.length || work.some(s => !eligible.has(assignments.get(s.id) ?? "")))
        throw new WorkflowError("Assign each action and decision to a current department member.", 409);
      const automatic = input.assignments.filter(a => a.automatic);
      if (automatic.length) {
        const matches = assignmentMatches(user, people, map);
        for (const assignment of automatic) {
          const candidates = matches.get(assignment.step)?.candidates;
          if (candidates?.length !== 1 || candidates[0] !== assignment.user)
            throw new WorkflowError("An automatic match changed. Review the updated assignments before starting.", 409);
        }
      }
      const start = map.steps.find(s => s.kind === "start")!;
      const first = map.connections.find(edge => edge.from === start.id)!.to;
      const id = randomUUID();
      db().prepare(`INSERT INTO map_runs (id,map_id,revision,title,started_by,request_id,assignments,current_step,assignee,sequence,updated_at)
        VALUES (?,?,?,?,?,?,?,?,?,1,?)`).run(id, mapId, revision, input.title, user.id, input.requestId,
          JSON.stringify(Object.fromEntries(assignments)), first, assignments.get(first)!, at);
      event(id, 1, user, start.id, "Started", "", at);
      return { id };
    }
    const { run, map, assignments, blocked } = participant(user, input.runId);
    if (!run.assignee || run.sequence !== input.sequence) throw new WorkflowError("This run changed. Reload to see the current step.", 409);
    const sequence = run.sequence + 1;
    if (input.action === "replace") {
      if (user.id !== run.startedBy || !blocked) throw new WorkflowError("Only the starter can replace an unavailable assignee.", 403);
      const replacement = members(user, run.domainId).find(p => p.id === input.user);
      if (!replacement) throw new WorkflowError("Select a current department member.");
      assignments[run.step] = replacement.id;
      db().prepare("UPDATE map_runs SET assignments=?, assignee=?, sequence=?, updated_at=? WHERE id=?")
        .run(JSON.stringify(assignments), replacement.id, sequence, at, run.id);
      event(run.id, sequence, user, run.step, "Reassigned", replacement.name, at);
    } else {
      if (user.id !== run.assignee) throw new WorkflowError("Only the current assignee can complete this step.", 403);
      const edge = map.connections[input.path];
      if (!edge || edge.from !== run.step) throw new WorkflowError("Choose a valid outcome for this step.");
      const next = map.steps.find(s => s.id === edge.to)!;
      db().prepare("UPDATE map_runs SET current_step=?, assignee=?, sequence=?, updated_at=? WHERE id=?")
        .run(next.id, next.kind === "end" ? null : assignments[next.id], sequence, at, run.id);
      event(run.id, sequence, user, run.step, edge.label ? "Completed · " + edge.label : "Completed", input.note, at);
    }
    return { id: run.id };
  });
}
