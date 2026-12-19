import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount, type Actor } from "../src/lib/accounts";
import { departmentLibraryLinks } from "../src/lib/department-library";
import { moduleDetail, setDepartmentTool } from "../src/lib/module-setup";
import { projectWorkspace, saveProjectChange } from "../src/lib/projects";
import { resourcePermissions } from "../src/lib/resource-permissions";
import { teamToolCatalog } from "../src/lib/team-tools";
import { listAssignedWork } from "../src/lib/work-queue";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function fixture(tag: string) {
  function person(name: string, role: "employee" | "function_owner" = "employee") {
    const email = `${tag}-${name}@projects.invalid`;
    createAccount({ name, email, role, password: "Fictional project password" });
    return accountByEmail(email)!;
  }
  const owner = person("Owner", "function_owner"), admin = person("Admin"), lead = person("Lead"),
    member = person("Member"), peer = person("Peer"), outsider = person("Outsider");
  const { id } = createDomain(owner, tag + " delivery"), other = createDomain(owner, tag + " other");
  setDomainMember(owner, id, admin.id, "admin");
  for (const user of [lead, member, peer]) setDomainMember(owner, id, user.id, "user");
  const install = (installed: boolean, domainId = id) => setDepartmentTool(owner, { templateId: "project-management", domainId, installed });
  install(true);
  install(true, other.id);
  const save = (actor: Actor, input: unknown, domainId = id) => saveProjectChange(actor, domainId, input);
  const plan = { name: "Portal", goal: "Self-service orders", targetDate: "2030-02-01", leadId: lead.id };
  const { projectId } = save(lead, { operation: "create", ...plan });
  const task = { title: "Test order history", details: "Include refunds", dueDate: "2020-01-01",
    assigneeId: member.id, stream: "Tech", kind: "Story", priority: "High" };
  const add = { operation: "add", projectId, ...task };
  const { taskId } = save(peer, add);
  const update = { operation: "update", taskId, projectId, status: "doing", note: "", revision: 1 };
  const read = (actor: Actor) => projectWorkspace(actor, id, projectId, taskId);
  const queue = (actor: Actor) => listAssignedWork(actor, []).filter(item => item.kind === "project");
  return { id, other, owner, admin, lead, member, peer, outsider, plan, task, projectId, add, update, install, save, read, queue };
}

test("project access follows installation, membership and record scope, including Work and direct links", () => {
  const { id, other, owner, lead, member, outsider, projectId, add, update, install, save, read, queue } = fixture("access");
  assert.deepEqual(moduleDetail(outsider, id).objects, []);
  assert.deepEqual(teamToolCatalog(outsider), []);
  assert.equal(teamToolCatalog(member)[0].objectId, "team-projects");
  assert.equal(departmentLibraryLinks(member, id).get("object:team-projects"), `/team/${id}?view=projects`);
  const permissions = (user: Actor) => resourcePermissions(owner, id, user.id).resources
    .find(r => r.id === "project-management")!.checks.map(c => c.result);
  assert.deepEqual(permissions(member), ["Allowed", "Conditional", "Conditional"]);
  assert.deepEqual(permissions(outsider), ["Denied", "Denied", "Denied"]);
  for (const user of [outsider, { ...outsider, role: "function_owner" as const }]) {
    assert.throws(() => projectWorkspace(user, id), /unavailable/);
    assert.throws(() => read(user), /unavailable/);
    assert.throws(() => save(user, add), /unavailable/);
  }
  assert.throws(() => projectWorkspace(owner, other.id, projectId), /unavailable/);
  assert.throws(() => save(owner, update, other.id), /unavailable/);
  assert.throws(() => save(lead, { ...add, assigneeId: outsider.id }), /current department member/);
  const original = read(member);
  assert.equal(queue(member)[0].due, add.dueDate);
  assert.match(queue(member)[0].href, new RegExp(`project=${projectId}&task=${update.taskId}`));
  install(false);
  assert.throws(() => read(owner), /unavailable/);
  assert.throws(() => save(lead, add), /unavailable/);
  assert.equal(queue(member).length, 0);
  install(true);
  assert.deepEqual(read(member), original);
  setDomainMember(owner, id, member.id, null);
  assert.equal(queue(member).length, 0);
  assert.throws(() => read(member), /unavailable/);
  assert.throws(() => save(member, update), /unavailable/);
});

test("assignees report progress, leads plan and reassign, and closed projects preserve their history", () => {
  const { id, admin, lead, member, peer, outsider, plan, task, projectId, add, update, save, read, queue } = fixture("delivery");
  const close = { operation: "close", projectId, revision: 1 };
  const edit = { operation: "edit", ...plan, projectId, revision: 1, leadId: peer.id };
  const blocked = { ...update, status: "blocked" };
  assert.throws(() => save(peer, update), /unavailable/);
  assert.throws(() => save(member, { ...update, changes: task }), /unavailable/);
  assert.throws(() => save(member, edit), /unavailable/);
  assert.throws(() => save(lead, { ...edit, leadId: outsider.id }), /current department member/);
  assert.throws(() => save(lead, { ...add, dueDate: "2030-02-29" }), /Check/);
  assert.throws(() => save(member, { ...update, status: "invalid" }), /Check/);
  assert.throws(() => save(member, blocked), /Describe/);
  assert.throws(() => save(member, { ...update, status: "todo" }), /progress note/);
  save(member, { ...blocked, note: "Missing sandbox access" });
  const portfolio = projectWorkspace(peer, id);
  assert.ok("projects" in portfolio);
  const progress = portfolio.projects[0];
  assert.equal(progress.blocked, 1);
  assert.equal(progress.overdue, 1);
  assert.equal(progress.done, 0);
  assert.throws(() => save(member, update), /changed/);
  assert.throws(() => save(lead, close), /Finish/);
  save(lead, { ...update, revision: 2, changes: { ...task, assigneeId: peer.id, stream: "Shared" } });
  assert.equal(queue(member).length, 0);
  assert.equal(queue(peer).length, 1);
  assert.throws(() => save(member, { ...update, revision: 3 }), /unavailable/);
  save(peer, { ...update, revision: 3, status: "done", note: "Tests passed" });
  assert.equal(queue(peer).length, 0);
  save(lead, edit);
  assert.throws(() => save(lead, { ...close, revision: 2 }), /unavailable/);
  assert.throws(() => save(admin, close), /changed/);
  save(admin, { ...close, revision: 2 });
  assert.throws(() => save(admin, add), /Reopen/);
  assert.throws(() => save(peer, { ...update, revision: 4 }), /Reopen/);
  save(peer, { ...close, operation: "reopen", revision: 3 });
  const result = read(member);
  assert.ok("tasks" in result);
  assert.equal(result.project.closed, 0);
  assert.deepEqual(result.tasks[0].events.map(event => event.actor), ["Peer", "Lead", "Member", "Peer"]);
  assert.equal(result.tasks[0].events[2].note, "Missing sandbox access");
  const second = save(lead, { operation: "create", ...plan, name: "Second" });
  assert.throws(() => save(admin, { ...update, projectId: second.projectId, revision: 4 }), /unavailable/);
  assert.throws(() => projectWorkspace(lead, id, second.projectId, update.taskId), /unavailable/);
});
