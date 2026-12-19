import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createAccount, accountByEmail } from "../src/lib/accounts";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { approveDepartmentMap, saveDepartmentMap } from "../src/lib/department-process-maps";
import { createDirectoryPerson, updateEmployeeRecord } from "../src/lib/organisation";
import { importMapMarkdown } from "../src/lib/map-markdown";
import { changeMapRun, runSetup, readMapRun, runChecks } from "../src/lib/map-runs";
import { checkMapHealth } from "../src/lib/map-health";
import { listAssignedWork } from "../src/lib/work-queue";

const dir = mkdtempSync(join(tmpdir(), "map-runs-"));
process.env.WORKSHAPE_DB = join(dir, "test.sqlite");
after(() => rmSync(dir, { recursive: true, force: true }));
function account(name: string, role: "function_owner" | "employee" | "manager" | "hr" = "employee") {
  const email = name + "@runs.invalid";
  createAccount({ name, role, email, password: "Synthetic test password" });
  return accountByEmail(email)!;
}

test("execution approval, assignment, version pinning, decision history and participant boundaries", () => {
  const owner = account("owner", "function_owner"), starter = account("starter"), reviewer = account("reviewer"),
    admin = account("admin"), outsider = account("outsider");
  const d = createDomain(owner, "Map execution");
  for (const user of [starter, reviewer, admin]) setDomainMember(owner, d.id, user.id, user === admin ? "admin" : "user");
  const map = importMapMarkdown("# Access\n- Request received\n- Check ID\n- Verified?\n- Access granted", "access.md");
  const [start, check, decide] = map.steps;
  decide.kind = "decision";
  map.connections[2].label = "Yes";
  map.connections.push({ from: decide.id, to: check.id, label: "Retry" });
  const { id: mapId, revision } = saveDepartmentMap(admin, d.id, null, 0, map);
  approveDepartmentMap(admin, d.id, mapId, revision);
  const enable = { action: "enable", mapId, revision };
  const launch = { action: "start", mapId, revision, title: "Example one", requestId: randomUUID(),
    assignments: [{ step: check.id, user: starter.id }, { step: decide.id, user: reviewer.id }] };
  assert.throws(() => changeMapRun(starter, launch), /enable/);
  assert.throws(() => changeMapRun({ ...admin, role: "function_owner" }, enable), /function owner/);
  changeMapRun(owner, enable);
  assert.throws(() => runSetup(outsider, mapId), /unavailable/);
  assert.throws(() => changeMapRun(outsider, launch), /unavailable/);
  for (const assignments of [[], launch.assignments.slice(0,1), [...launch.assignments, { step: start.id, user: outsider.id }],
    [launch.assignments[0], { step: decide.id, user: outsider.id }]]) {
    assert.throws(() => changeMapRun(starter, { ...launch, assignments }));
  }
  const { id: runId } = changeMapRun(starter, launch);
  assert.equal(changeMapRun(starter, launch).id, runId);
  assert.equal(runSetup(starter, mapId).runs.length, 1);
  for (const actor of [owner, admin]) {
    assert.equal(runSetup(actor, mapId).runs.length, 0);
    assert.throws(() => readMapRun(actor, runId), /unavailable/);
  }
  const queue = (actor: typeof starter) => listAssignedWork(actor, []).filter(item => item.kind === "run");
  assert.equal(queue(starter)[0].href, "/runs/" + runId);
  assert.equal(queue(reviewer).length, 0);
  const complete = { action: "complete", runId, sequence: 1, path: 1, note: "Looks good" };
  assert.throws(() => changeMapRun(reviewer, complete), /current assignee/);
  assert.throws(() => changeMapRun(admin, complete), /unavailable/);
  assert.throws(() => changeMapRun(starter, { ...complete, path: 0 }), /valid outcome/);
  saveDepartmentMap(admin, d.id, mapId, revision, { ...map, name: "New draft" });
  assert.throws(() => changeMapRun(starter, { ...launch, requestId: randomUUID() }), /changed/);
  assert.throws(() => changeMapRun(starter, { ...launch, requestId: randomUUID(), revision: 2 }), /enable/);
  assert.equal(readMapRun(starter, runId).name, "Access");
  changeMapRun(starter, complete);
  assert.equal(queue(starter).length, 0);
  assert.equal(queue(reviewer).length, 1);
  assert.throws(() => changeMapRun(starter, complete), /changed/);
  changeMapRun(reviewer, { ...complete, sequence: 2, path: 3, note: "Retry check" });
  assert.throws(() => changeMapRun(starter, complete), /changed/);
  changeMapRun(starter, { ...complete, sequence: 3 });
  setDomainMember(owner, d.id, reviewer.id, null);
  assert.equal(queue(reviewer).length, 0);
  assert.throws(() => readMapRun(reviewer, runId), /unavailable/);
  assert.throws(() => changeMapRun(reviewer, { ...complete, sequence: 4, path: 2 }), /unavailable/);
  changeMapRun(starter, { action: "replace", runId, sequence: 4, user: admin.id });
  changeMapRun(admin, { ...complete, sequence: 5, path: 2 });
  const result = readMapRun(starter, runId);
  assert.ok(result.done);
  assert.deepEqual(result.events.map(e => e.action), ["Started", "Completed", "Completed · Retry", "Completed", "Reassigned", "Completed · Yes"]);
  assert.equal(queue(admin).length, 0);
  assert.throws(() => changeMapRun(admin, { ...complete, sequence: 6 }), /changed/);
});

test("structural blockers are enforced without AI and health respects access and revision", async () => {
  const owner = account("checkOwner","function_owner"), outsider = account("stranger");
  const d = createDomain(owner, "Map health");
  const map = importMapMarkdown("# Access\n- Receive\n- Check\n- Send\n- Done", "access.md");
  map.connections.push({ from: map.steps[1].id, to: map.steps[3].id, label: "Skip" });
  const { id: mapId, revision } = saveDepartmentMap(owner, d.id, null, 0, map);
  assert.throws(() => changeMapRun(owner, { action: "enable", mapId, revision }), /single next step/);
  assert.equal(runChecks(map, new Set()).warnings.length, 2);
  map.questions = ["Who reviews?"];
  assert.ok(runChecks(map, new Set()).blockers.some(s => s.includes("questions")));
  const signal = AbortSignal.timeout(1000);
  await assert.rejects(async () => checkMapHealth(outsider, mapId, revision, signal), /unavailable/);
  await assert.rejects(async () => checkMapHealth(owner, mapId, 999, signal), /changed/);
  const previous = process.env.OPENAI_API_KEY;
  try {
    delete process.env.OPENAI_API_KEY;
    await assert.rejects(checkMapHealth(owner, mapId, revision, signal), /manual checks/);
  } finally { if (previous) process.env.OPENAI_API_KEY = previous; }
});

test("run setup resolves owners from eligible accounts only and rechecks live suggestions on launch", () => {
  const owner = account("autoadmin", "function_owner"), starter = account("Jordan"), manager = account("Morgan", "manager");
  const admin = account("Casey","hr"), second = account("Sam"), outsider = account("Jamie");
  const domain = createDomain(owner, "Assignments");
  for (const user of [starter, manager, admin, second]) setDomainMember(owner, domain.id, user.id, user.id === admin.id ? "admin" : "user");
  function profile(personId: string, jobTitle: string, department: string, expectedRevision = 1) {
    updateEmployeeRecord(owner, { personId, jobTitle, department, managerId: manager.id, expectedRevision });
  }
  profile(starter.id, "Analyst", "Finance");
  profile(second.id, "Analyst", "Finance");
  profile(admin.id, "Payroll Lead", "People");
  profile(outsider.id, "Security Officer", "IT");
  createDirectoryPerson(owner, { name: "Directory Person", jobTitle: "Payroll Lead", department: "People",
    managerId: null, isManager: false });
  const owners = ["Requester", "MANAGER", "payroll   lead", "analyst", "Finance team", "People", "HR", "Department admin",
    "Security Officer", "Directory Person", "Sam", "", "Missing role", "Function owner"];
  const map = importMapMarkdown(["# Access", "- Start", ...owners.map((_, i) => "- Task " + i), "- Done"].join("\n"), "access.md");
  owners.forEach((label, index) => { map.steps[index+1].owner = label; });
  const { id: mapId, revision } = saveDepartmentMap(owner, domain.id, null, 0, map);
  assert.equal(runSetup(starter, mapId).steps[1].match, undefined);
  changeMapRun(owner, { action: "enable", mapId, revision });
  // Use the account captured before the reporting line was saved.
  const setup = runSetup(starter, mapId);
  assert.deepEqual(setup.steps.slice(1, -1).map(s => s.match?.candidates), [
    [starter.id], [manager.id], [admin.id], [starter.id, second.id], [starter.id, second.id], [admin.id], [admin.id],
    [owner.id, admin.id], [], [], [second.id], [], [], [owner.id],
  ]);
  assert.equal(setup.steps[0].match, undefined);
  assert.equal(setup.steps.at(-1)?.match, undefined);
  assert.ok(!JSON.stringify(setup).includes(outsider.id));
  assert.ok(!JSON.stringify(setup).includes(manager.email));
  assert.throws(() => runSetup(outsider, mapId), /unavailable/);
  const launch = { action: "start", mapId, revision, requestId: randomUUID(), title: "Sample",
    assignments: setup.steps.slice(1,-1).map(({ id: step, match }) => match?.candidates.length === 1
      ? { step, user: match.candidates[0], automatic: true } : { step, user: starter.id }) };
  profile(second.id, "Payroll Lead", "Finance", 2);
  assert.throws(() => changeMapRun(starter, launch), /automatic match changed/);
  assert.equal(runSetup(starter, mapId).runs.length, 0);
  launch.assignments[2] = { step: map.steps[3].id, user: second.id };
  const run = changeMapRun(starter, launch);
  profile(second.id, "Analyst", "Finance", 3);
  assert.equal(readMapRun(starter, run.id).steps[3].person, second.name);
  setDomainMember(owner, domain.id, manager.id, null);
  assert.deepEqual(runSetup(starter, mapId).steps[2].match?.candidates, []);
  assert.throws(() => changeMapRun(starter, { ...launch, requestId: randomUUID() }), /current department member/);
});
