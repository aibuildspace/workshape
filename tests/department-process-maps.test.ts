import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { accountByEmail, createAccount, type Actor } from "../src/lib/accounts";
import { approvedDepartmentMaps, approveDepartmentMap, listDepartmentMaps, newDepartmentMap,
  readDepartmentMap, requestFormMaps, saveDepartmentMap, type DepartmentMap } from "../src/lib/department-process-maps";
import { mapReviewFindings, mapReviewIssues } from "../src/lib/department-map-review";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { importMapMarkdown } from "../src/lib/map-markdown";
import { assignProcessDomain, createDomain, editableProcess, saveDefinition, setAppTemplateInstalled, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "employee"): Actor {
  const email = `${name}@map-fixture.invalid`;
  createAccount({ email, name, role, password: "Test account password only" });
  return accountByEmail(email)!;
}

test("request forms link to exact, current map steps only while the form is installed and the map is readable", () => {
  const owner = account("form-owner", "function_owner");
  const member = account("form-reader", "employee");
  const dept = createDomain(owner, "Linked forms");
  setDomainMember(owner, dept.id, member.id, "user");
  const template = { templateId: "leave", domainId: dept.id, installed: true, processId: null, expectedRevision: null };
  const { id } = setAppTemplateInstalled(owner, template);
  const published = saveDefinition(owner, editableProcess(owner, id), true);
  const map = importMapMarkdown("# Leave request\n- Submit leave\n- Review request\n- Confirm decision", "leave.md");
  const blank = saveDepartmentMap(member, dept.id, null, 0, map);
  assert.deepEqual(requestFormMaps(member, id, 1), [], "matching names confer no relationship");
  const reference = `app:${id}:v1`;
  map.steps[0].sourceIds = [reference];
  map.steps[2].sourceIds = [reference, reference];
  map.steps.reverse();
  const linked = saveDepartmentMap(member, dept.id, null, 0, map);
  const [entry] = requestFormMaps(member, id, 1);
  assert.equal(entry.href, `/modules/${dept.id}/maps/${linked.id}`);
  assert.equal(entry.draft, true);
  assert.deepEqual(entry.steps, [
    { id: "step_1", number: 1, label: "Submit leave" },
    { id: "step_3", number: 3, label: "Confirm decision" },
  ]);
  approveDepartmentMap(owner, dept.id, linked.id, linked.revision);
  assert.equal(requestFormMaps(member, id, 1)[0].draft, false);
  saveDepartmentMap(member, dept.id, blank.id, 1, map);
  assert.equal(requestFormMaps(member, id, 1).length, 2);
  assert.deepEqual(requestFormMaps(member, id, 2), []);
  setDomainMember(owner, dept.id, member.id, null);
  assert.deepEqual(requestFormMaps(member, id, 1), []);
  assert.throws(() => readDepartmentMap(member, dept.id, linked.id, "editor"), /unavailable/);
  setAppTemplateInstalled(owner, { ...template, processId: id, expectedRevision: published.revision, installed: false });
  assert.deepEqual(requestFormMaps(owner, id, 1), []);
  assert.equal(readDepartmentMap(owner, dept.id, linked.id, "editor").sources.some((item) => item.id === reference), false);
  setAppTemplateInstalled(owner, { ...template, processId: id, expectedRevision: published.revision });
  assert.equal(requestFormMaps(owner, id, 1).length, 2);
  const draft = editableProcess(owner, id);
  saveDefinition(owner, { ...draft, draft: { ...draft.draft, name: "Leave request revised" } }, true);
  assert.deepEqual(requestFormMaps(owner, id, 1), []);
  assert.deepEqual(requestFormMaps(owner, id, 2), []);
  assert.equal(readDepartmentMap(owner, dept.id, linked.id, "editor").sources.some((item) => item.id === reference), false);
});

test("map resource destinations follow department placement and tool access and stay out of model context", () => {
  const owner = account("resource-owner", "function_owner");
  const member = account("resource-member", "employee");
  const dept = createDomain(owner, "Map resources");
  setDomainMember(owner, dept.id, member.id, "user");
  for (const templateId of ["payroll-handoff", "recruitment", "employee-lifecycle", "action-tracker"]) {
    approveWorkspaceTemplate(owner, { templateId, domainId: dept.id, newDomainName: "", proposalId: null });
  }
  const form = saveDefinition(owner, { id: null, revision: 0, ownerId: owner.id, hrReviewerId: "", questions: [],
    draft: { name: "Employee request", purpose: "Collect employee information.", escalation: null,
      fields: [{ key: "title", label: "Title", type: "text", required: true, options: [] }] } }, true, dept.id);
  const reference = `app:${form.id}:v1`;
  const links = (actor: Actor) => new Map(newDepartmentMap(actor, dept.id, "editor").sources
    .map((item) => [item.id, "href" in item ? item.href : undefined]));
  const accessible = links(member);
  assert.equal(accessible.get(reference), `/processes/${form.id}/request`);
  assert.equal(accessible.get("tool:action-tracker"), `/team/${dept.id}?view=actions`);
  assert.equal(accessible.get("object:employees"), `/objects/employees?module=${dept.id}`);
  assert.equal(accessible.get("tool:payroll-handoff"), undefined);
  assert.equal(accessible.get("object:payroll-batches"), undefined);
  assert.equal(accessible.get("tool:recruitment"), undefined);
  assert.equal(accessible.get("object:recruitment-candidates"), undefined);
  assert.equal(links(owner).get("tool:payroll-handoff"), `/payroll/${dept.id}`);
  assert.ok(newDepartmentMap(owner, dept.id).sources.every((source) => !("href" in source)));
  const map = importMapMarkdown("# Employee request\n- Submit request\n- Done", "request.md");
  map.steps[0].sourceIds.push(reference);
  saveDepartmentMap(owner, dept.id, null, 0, map);
  assert.equal(requestFormMaps(member, form.id, 1).length, 1);
  for (let i = 0; i < 31; i++) {
    const prior = editableProcess(owner, form.id);
    saveDefinition(owner, { ...prior, id: null, revision: 0, draft: { ...prior.draft, name: `Other form ${i}` } }, true, dept.id);
  }
  assert.equal(newDepartmentMap(member, dept.id).sources.filter((item) => item.kind === "Published app").length, 30);
  assert.equal(links(member).get(reference), `/processes/${form.id}/request`);
  assignProcessDomain(owner, form.id, createDomain(owner, "Different placement").id);
  assert.deepEqual(requestFormMaps(owner, form.id, 1), []);
  assert.equal(links(owner).has(reference), false);
});

test("department maps require membership, reject stale edits, and expose only approved versions to AI", () => {
  const owner = account("map-owner", "function_owner");
  const admin = account("map-admin", "employee");
  const member = account("map-member", "employee");
  const outsider = account("map-outsider", "employee");
  const department = createDomain(owner, "Map pilot");
  setDomainMember(owner, department.id, admin.id, "admin");
  setDomainMember(owner, department.id, member.id, "user");
  assert.throws(() => listDepartmentMaps(outsider, department.id), /unavailable/);
  assert.throws(() => newDepartmentMap(outsider, department.id), /unavailable/);
  const map = { name: "Leave flow", purpose: "Show leave handoffs", steps: [
    { id: "start", kind: "start", label: "Employee asks", owner: "Employee", detail: "", sourceIds: [] },
    { id: "review", kind: "action", label: "Manager reviews", owner: "Manager", detail: "", sourceIds: [] },
    { id: "done", kind: "end", label: "Request complete", owner: "", detail: "", sourceIds: [] },
  ], connections: [{ from: "start", to: "review", label: "" }, { from: "review", to: "done", label: "" }], questions: [] };
  assert.throws(() => saveDepartmentMap(outsider, department.id, null, 0, map), /unavailable/);
  assert.throws(() => saveDepartmentMap(member, department.id, null, 0, { ...map,
    connections: [{ from: "start", to: "missing", label: "" }] }), /Connect two different/);
  const first = saveDepartmentMap(member, department.id, null, 0, map);
  assert.equal(first.revision, 1);
  assert.equal(readDepartmentMap(member, department.id, first.id).map.name, "Leave flow");
  assert.equal(saveDepartmentMap(member, department.id, first.id, 1, { ...map, questions: ["Who reviews exceptions?"] }).revision, 2);
  assert.equal(approvedDepartmentMaps(member, department.id).length, 0);
  assert.throws(() => approveDepartmentMap(member, department.id, first.id, 2), /department admin/);
  assert.throws(() => approveDepartmentMap(admin, department.id, first.id, 0), /changed/);
  assert.throws(() => approveDepartmentMap(admin, department.id, first.id, 2), /Resolve the map questions/);
  assert.equal(saveDepartmentMap(member, department.id, first.id, 2, map).revision, 3);
  assert.equal(approveDepartmentMap(admin, department.id, first.id, 3).version, 1);
  assert.equal(approvedDepartmentMaps(member, department.id)[0]?.map.name, "Leave flow");
  assert.throws(() => approvedDepartmentMaps(outsider, department.id), /unavailable/);
  assert.throws(() => saveDepartmentMap(member, department.id, first.id, 0, map), /changed/);
  const revised = { ...map, purpose: "Updated handoffs" };
  assert.equal(saveDepartmentMap(member, department.id, first.id, 3, revised).revision, 4);
  assert.equal(approvedDepartmentMaps(member, department.id)[0]?.map.purpose, "Show leave handoffs");
  assert.equal(approveDepartmentMap(admin, department.id, first.id, 4).version, 2);
  assert.equal(approvedDepartmentMaps(member, department.id)[0]?.map.purpose, "Updated handoffs");
  const second = saveDepartmentMap(member, department.id, null, 0, { ...map, name: "Onboarding" });
  assert.notEqual(second.id, first.id);
  assert.deepEqual(listDepartmentMaps(member, department.id).map((item) => item.name).sort(), ["Leave flow", "Onboarding"]);
  assert.equal(approvedDepartmentMaps(member, department.id).length, 1);
  assert.throws(() => readDepartmentMap(member, department.id, "00000000-0000-4000-8000-000000000000"), /unavailable/);
  const positioned = { ...map, steps: map.steps.map((step, index) => ({ ...step, position: { x: 150 + index * 260, y: 80 } })) };
  assert.equal(saveDepartmentMap(member, department.id, second.id, 1, positioned).revision, 2);
  assert.deepEqual(readDepartmentMap(member, department.id, second.id).map.steps[1]?.position, { x: 410, y: 80 });
  const otherDepartment = createDomain(owner, "Other map pilot");
  assert.throws(() => readDepartmentMap(owner, otherDepartment.id, first.id), /unavailable/);
});

test("incomplete and ambiguous process maps stay drafts until reviewed", () => {
  const owner = account("review-owner", "function_owner");
  const department = createDomain(owner, "Map review pilot");
  const map = { name: "Request review", purpose: "", steps: [
    { id: "start", kind: "start", label: "Request received", owner: "", detail: "", sourceIds: [] },
    { id: "check", kind: "decision", label: "Is it complete?", owner: "", detail: "", sourceIds: [] },
    { id: "done", kind: "end", label: "Request finished", owner: "", detail: "", sourceIds: [] },
  ], connections: [{ from: "start", to: "check", label: "" }, { from: "check", to: "done", label: "" }], questions: [] };
  const draft = saveDepartmentMap(owner, department.id, null, 0, map);
  assert.match(mapReviewIssues(map as Parameters<typeof mapReviewIssues>[0]).join(" "), /two outgoing paths/);
  assert.throws(() => approveDepartmentMap(owner, department.id, draft.id, 1), /two outgoing paths/);
  const complete = { ...map, steps: [...map.steps,
    { id: "revise", kind: "action", label: "Request more detail", owner: "", detail: "", sourceIds: [] }],
    connections: [...map.connections,
      { from: "check", to: "revise", label: "No" }, { from: "revise", to: "check", label: "" }] };
  assert.match(mapReviewIssues(complete as Parameters<typeof mapReviewIssues>[0]).join(" "), /different condition/);
  const labeled = { ...complete, connections: complete.connections.map((edge) =>
    edge.from === "check" && edge.to === "done" ? { ...edge, label: "Yes" } : edge) };
  assert.deepEqual(mapReviewIssues(labeled as Parameters<typeof mapReviewIssues>[0]), []);
  assert.equal(saveDepartmentMap(owner, department.id, draft.id, 1, labeled).revision, 2);
  assert.equal(approveDepartmentMap(owner, department.id, draft.id, 2).version, 1);
});

test("process review targets the links and boxes that need repair", () => {
  const map: DepartmentMap = { name: "Review flow", purpose: "", questions: [], steps: [
    { id: "start", kind: "start", label: "Start", owner: "", detail: "", sourceIds: [] },
    { id: "check", kind: "decision", label: "Check", owner: "", detail: "", sourceIds: [] },
    { id: "done", kind: "end", label: "Done", owner: "", detail: "", sourceIds: [] },
    { id: "returned", kind: "end", label: "Returned", owner: "", detail: "", sourceIds: [] },
    { id: "orphan", kind: "action", label: "Follow up", owner: "", detail: "", sourceIds: [] },
  ], connections: [
    { from: "start", to: "check", label: "" }, { from: "check", to: "done", label: "Ready" },
    { from: "check", to: "returned", label: " ready " }, { from: "done", to: "start", label: "" },
  ] };
  const targets = mapReviewFindings(map).map((finding) => finding.targets);
  assert.deepEqual(targets, [
    [{ kind: "link", index: 3, field: "remove" }],
    [{ kind: "link", index: 2, field: "condition" }],
    [{ kind: "link", index: 3, field: "remove" }],
    [{ kind: "outline-link", id: "orphan", endpoint: "to" }],
    [{ kind: "outline-link", id: "orphan", endpoint: "from" }],
  ]);
  assert.deepEqual(mapReviewFindings({ ...map, connections: map.connections.slice(0, 2) })[0]?.targets,
    [{ kind: "box", id: "check", field: "next" }]);
});

test("an existing single department map is retained as a process with its approved version", () => {
  const directory = mkdtempSync(join(tmpdir(), "workshape-map-migration-"));
  const location = join(directory, "workshape.sqlite");
  const run = (script: string) => spawnSync(process.execPath,
    ["--import", "tsx", "--input-type=module", "-e", script],
    { cwd: process.cwd(), env: { ...process.env, WORKSHAPE_DB: location }, encoding: "utf8" });
  const domainId = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const userId = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const definition = JSON.stringify({ name: "Legacy flow", purpose: "Original map", steps: [], connections: [], questions: [] });
  try {
    const seed = run(`const {db}=await import('./src/lib/db.ts'); const d=db();
      d.prepare('INSERT INTO users (id,email,name,role,password_hash) VALUES (?,?,?,?,?)').run(${JSON.stringify(userId)},'legacy@fixture.invalid','Legacy','function_owner','test');
      d.prepare('INSERT INTO domains (id,name,created_by,created_at) VALUES (?,?,?,?)').run(${JSON.stringify(domainId)},'Legacy department',${JSON.stringify(userId)},'2026-01-01');
      d.prepare('INSERT INTO department_process_maps (domain_id,draft,revision,approved_version,approved_revision,updated_by,updated_at) VALUES (?,?,?,?,?,?,?)')
        .run(${JSON.stringify(domainId)},${JSON.stringify(definition)},2,1,1,${JSON.stringify(userId)},'2026-01-02');
      d.prepare('INSERT INTO department_process_map_versions (domain_id,version,definition,approved_by,approved_at) VALUES (?,?,?,?,?)')
        .run(${JSON.stringify(domainId)},1,${JSON.stringify(definition)},${JSON.stringify(userId)},'2026-01-01');`);
    assert.equal(seed.status, 0, seed.stderr);
    const reopened = run(`const {db}=await import('./src/lib/db.ts'); const d=db();
      const row=d.prepare('SELECT m.id, m.approved_version AS version, v.definition FROM department_flow_maps m JOIN department_flow_map_versions v ON v.map_id=m.id AND v.version=m.approved_version WHERE m.id=?').get(${JSON.stringify(domainId)});
      console.log(JSON.stringify(row));`);
    assert.equal(reopened.status, 0, reopened.stderr);
    const migrated = JSON.parse(reopened.stdout.trim()) as { id: string; version: number; definition: string };
    assert.equal(migrated.id, domainId);
    assert.equal(migrated.version, 1);
    assert.equal(JSON.parse(migrated.definition).name, "Legacy flow");
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
