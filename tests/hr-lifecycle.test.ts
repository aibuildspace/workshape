import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { assignedLifecycleWork, cancelLifecyclePlan, changeLifecycleTask, createLifecyclePlan, lifecyclePlanDetail,
  lifecyclePlanOptions, lifecycleTaskDetail, lifecycleWorkspace } from "../src/lib/hr-lifecycle";
import { lifecycleDueDate, weekdayAlternative } from "../src/lib/hr-lifecycle-fields";
import { approveWorkspaceTemplate, moduleDetail } from "../src/lib/module-setup";
import { createDirectoryPerson, setDirectoryPersonArchived } from "../src/lib/organisation";
import { resourcePermissions } from "../src/lib/resource-permissions";
import { listAssignedWork } from "../src/lib/work-queue";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function person(name: string, role: Role = "employee") {
  const email = `${name}@hr.invalid`;
  createAccount({ name, email, role, password: "Fictional workspace password 2026" });
  return accountByEmail(email)!;
}

test("transition plans preserve the coordinator and task boundaries across assignment, queue, and direct links", () => {
  const owner = person("LifecycleOwner", "function_owner");
  const coordinator = person("LifecycleCoordinator", "hr");
  const member = person("LifecycleMember");
  const replacement = person("LifecycleReplacement");
  const departmentAdmin = person("LifecycleAdmin", "manager");
  const outsider = person("LifecycleOutsider");
  const people = createDomain(owner, "People Lifecycle");
  const other = createDomain(owner, "Other Lifecycle");
  setDomainMember(owner, people.id, coordinator.id, "admin");
  setDomainMember(owner, people.id, departmentAdmin.id, "admin");
  setDomainMember(owner, people.id, member.id, "user");
  setDomainMember(owner, people.id, replacement.id, "user");
  const install = (domainId: string) => approveWorkspaceTemplate(owner, {
    templateId: "employee-lifecycle", domainId, newDomainName: "", proposalId: null,
  });
  assert.throws(() => lifecycleWorkspace(owner, people.id), /unavailable/);
  assert.equal(install(people.id).changed, true);
  assert.equal(install(people.id).changed, false);
  install(other.id);
  assert.equal(moduleDetail(member, people.id).objects.some(({ id }) => id === "employees"), true);
  assert.equal(moduleDetail(outsider, people.id).tools.some(({ id }) => id === "employee-lifecycle"), false);
  assert.throws(() => lifecycleWorkspace(outsider, people.id), /unavailable/);

  const starter = createDirectoryPerson(owner, { name: "Fictional starter", jobTitle: "Analyst",
    department: "People", managerId: null, isManager: false });
  const input = { id: randomUUID(), employeeId: starter.id, targetDate: "2027-01-02", kind: "onboarding",
    tasks: [{ title: "Confirm equipment", offset: -3, assigneeId: member.id },
      { title: "Hold orientation", offset: 0, assigneeId: replacement.id }] };
  assert.equal(lifecyclePlanOptions(coordinator, people.id).employees.some(({ id }) => id === starter.id), true);
  assert.throws(() => lifecyclePlanOptions(departmentAdmin, people.id), /unavailable/);
  assert.throws(() => createLifecyclePlan(departmentAdmin, people.id, input), /unavailable/);
  assert.throws(() => createLifecyclePlan(coordinator, people.id, { ...input, tasks: [{ ...input.tasks[0], assigneeId: outsider.id }] }),
    /current department members/);
  const planId = createLifecyclePlan(coordinator, people.id, input);
  assert.equal(createLifecyclePlan(coordinator, people.id, input), planId);
  assert.throws(() => createLifecyclePlan(coordinator, people.id, { ...input, id: randomUUID() }), /already has an open plan/);
  assert.throws(() => createLifecyclePlan(coordinator, people.id, { ...input, targetDate: "2027-01-03" }), /already been saved/);
  const { tasks } = lifecyclePlanDetail(owner, people.id, planId);
  const [equipment, orientation] = tasks;
  assert.equal(equipment.dueDate, "2026-12-30");
  assert.equal(lifecycleWorkspace(member, people.id).plans.length, 0);
  assert.equal(lifecycleWorkspace(departmentAdmin, people.id).plans.length, 0);
  assert.throws(() => lifecyclePlanDetail(member, people.id, planId), /unavailable/);
  assert.throws(() => lifecyclePlanDetail(owner, other.id, planId), /unavailable/);
  assert.throws(() => lifecycleTaskDetail(member, people.id, orientation.id), /unavailable/);
  assert.throws(() => lifecycleTaskDetail(outsider, people.id, equipment.id), /unavailable/);
  assert.equal(lifecycleTaskDetail(member, people.id, equipment.id).employeeName, "Fictional starter");
  assert.deepEqual(lifecycleWorkspace(member, people.id).mine.map(({ id }) => id), [equipment.id]);
  const [row] = listAssignedWork(member, []).filter(({ kind }) => kind === "lifecycle");
  assert.equal(row.href, `/hr/${people.id}?task=${equipment.id}`);
  assert.doesNotMatch(JSON.stringify(row), /Fictional starter/);
  assert.equal(row.title, `Plan #${planId.slice(0, 8).toUpperCase()} · Confirm equipment`);
  assert.deepEqual(assignedLifecycleWork(outsider), []);

  const completion = { action: "complete", id: equipment.id, revision: equipment.revision };
  assert.throws(() => changeLifecycleTask(departmentAdmin, people.id, completion), /unavailable/);
  assert.throws(() => changeLifecycleTask(member, people.id, { ...completion, action: "reassign", assigneeId: replacement.id }),
    /unavailable/);
  changeLifecycleTask(coordinator, people.id, { ...completion, action: "reassign", assigneeId: replacement.id });
  assert.throws(() => changeLifecycleTask(member, people.id, completion), /unavailable/);
  assert.throws(() => changeLifecycleTask(replacement, people.id, completion), /changed/);
  setDomainMember(owner, people.id, replacement.id, null);
  assert.deepEqual(assignedLifecycleWork(replacement), []);
  assert.throws(() => lifecycleTaskDetail(replacement, people.id, equipment.id), /unavailable/);
  assert.throws(() => changeLifecycleTask(replacement, people.id, { ...completion, revision: equipment.revision + 1 }), /unavailable/);
  setDomainMember(owner, people.id, replacement.id, "user");
  changeLifecycleTask(replacement, people.id, { ...completion, revision: equipment.revision + 1 });
  changeLifecycleTask(replacement, people.id, { action: "complete", id: orientation.id, revision: orientation.revision });
  const closed = lifecyclePlanDetail(coordinator, people.id, planId);
  assert.equal(closed.plan.status, "completed");
  assert.deepEqual(closed.events.map(({ action }) => action), ["finished", "completed", "completed", "assigned", "assigned", "assigned", "created"]);
  assert.equal(assignedLifecycleWork(replacement).length, 0);
  assert.throws(() => cancelLifecyclePlan(coordinator, people.id, planId), /already complete/);
  const reported = resourcePermissions(owner, people.id, departmentAdmin.id).resources.find(({ id }) => id === "employee-lifecycle");
  assert.deepEqual(reported?.checks.map(({ result }) => result), ["Denied", "Conditional"]);
});

test("offboarding cancellation retains history while blocking further work, and uses calendar dates", () => {
  const owner = person("OffboardingOwner", "function_owner");
  const assignee = person("OffboardingAssignee");
  const people = createDomain(owner, "People Offboarding");
  approveWorkspaceTemplate(owner, { templateId: "employee-lifecycle", domainId: people.id, newDomainName: "", proposalId: null });
  setDomainMember(owner, people.id, assignee.id, "user");
  const employee = createDirectoryPerson(owner, {
    name: "Fictional colleague", jobTitle: "", department: "", managerId: null, isManager: false,
  });
  const input = { id: randomUUID(), employeeId: employee.id, targetDate: "2028-03-01", kind: "offboarding",
    tasks: [{ title: "Arrange equipment return", offset: -1, assigneeId: assignee.id }] };
  assert.equal(lifecycleDueDate("2028-03-01", -1), "2028-02-29");
  assert.equal(lifecycleDueDate("2027-02-29", 1), null);
  assert.equal(lifecycleDueDate("9999-12-31", 1), null);
  const planId = createLifecyclePlan(owner, people.id, input);
  const [task] = lifecyclePlanDetail(owner, people.id, planId).tasks;
  assert.throws(() => cancelLifecyclePlan(assignee, people.id, planId), /unavailable/);
  cancelLifecyclePlan(owner, people.id, planId);
  assert.equal(assignedLifecycleWork(assignee).length, 0);
  assert.equal(lifecycleTaskDetail(assignee, people.id, task.id).status, "cancelled");
  assert.throws(() => changeLifecycleTask(assignee, people.id, { action: "complete", id: task.id, revision: task.revision }), /changed/);
  setDirectoryPersonArchived(owner, employee.id, employee.revision, true);
  assert.equal(lifecyclePlanDetail(owner, people.id, planId).plan.employeeName, "Fictional colleague");
  assert.throws(() => createLifecyclePlan(owner, people.id, { ...input, id: randomUUID() }), /active employee/);
});

test("weekend suggestions respect the target, leap years and the offset limit", () => {
  assert.deepEqual(weekdayAlternative("2027-01-18", -2), { date: "2027-01-15", offset: -3 });
  assert.deepEqual(weekdayAlternative("2027-01-18", -1), { date: "2027-01-15", offset: -3 });
  assert.deepEqual(weekdayAlternative("2027-01-17", 0), { date: "2027-01-15", offset: -2 });
  assert.deepEqual(weekdayAlternative("2027-01-15", 1), { date: "2027-01-18", offset: 3 });
  assert.deepEqual(weekdayAlternative("2020-02-28", 2), { date: "2020-03-02", offset: 3 });
  assert.equal(weekdayAlternative("2027-01-18", -3), null);
  assert.equal(weekdayAlternative("2026-01-16", 365)?.date, null);
});
