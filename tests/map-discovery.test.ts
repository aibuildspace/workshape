import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { sampleRecruitmentRole } from "../src/components/recruitment-presentation";
import { mapSources } from "../src/lib/department-process-maps";
import { changeLifecycleTask, createLifecyclePlan, lifecyclePlanDetail } from "../src/lib/hr-lifecycle";
import { discoverMapContext } from "../src/lib/map-discovery";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { createDirectoryPerson } from "../src/lib/organisation";
import { addRecruitmentCandidate, saveRecruitmentRole } from "../src/lib/recruitment";
import { caseDetail, createDomain, decideCase, saveDefinition, setDomainMember, submitRequest } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: Role, managerEmail?: string) {
  const email = name + "@discovery.invalid";
  createAccount({ name, email, role, managerEmail, password: "Synthetic discovery test password" });
  return accountByEmail(email)!;
}

test("discovery limits recurring activity to relevant authorized workflows and distinct records", () => {
  const owner = account("Owner", "function_owner");
  const manager = account("Manager", "manager");
  const coordinator = account("Coordinator", "hr");
  const employee = account("Employee", "employee", manager.email);
  const { id } = createDomain(owner, "People discovery");
  setDomainMember(owner, id, manager.id, "admin");
  setDomainMember(owner, id, coordinator.id, "admin");
  setDomainMember(owner, id, employee.id, "user");
  for (const templateId of ["recruitment", "employee-lifecycle"])
    approveWorkspaceTemplate(owner, { templateId, domainId: id, newDomainName: "", proposalId: null });
  const roleId = randomUUID();
  saveRecruitmentRole(owner, id, { id: roleId, revision: 0, draft: sampleRecruitmentRole });
  const form = saveDefinition(owner, { id: null, revision: 0, ownerId: owner.id, hrReviewerId: "", questions: [],
    draft: { name: "New hire equipment", purpose: "Prepare equipment.", escalation: null,
      fields: [{ key: "kit", label: "Starter equipment", type: "text", required: true, options: [] }] } }, true, id);
  const sources = mapSources(owner, id, "assistant").sources;
  const observe = (actor: typeof owner, brief = "Complete new hire process") =>
    discoverMapContext(actor, id, null, brief, null, sources).observations;
  for (let i = 0; i < 5; i++) {
    if (i === 4) assert.deepEqual(observe(owner), []);
    addRecruitmentCandidate(owner, id, { id: randomUUID(), roleId, details: {
      name: "Confidential candidate", email: "private" + i + "@fixture.invalid", headline: "Coordinator", location: "London",
      summary: "Private background for a synthetic application.", experience: "Private work experience.",
    } });
    const person = createDirectoryPerson(owner, { name: "Confidential starter " + i, jobTitle: "Analyst",
      department: "People", managerId: null, isManager: false });
    const plan = createLifecyclePlan(owner, id, { id: randomUUID(), employeeId: person.id, kind: "onboarding",
      targetDate: "2027-01-02", tasks: [-1, -2].map((offset) => ({ title: "Private task " + offset, offset, assigneeId: employee.id })) });
    for (const task of lifecyclePlanDetail(owner, id, plan).tasks)
      changeLifecycleTask(employee, id, { action: "complete", id: task.id, revision: task.revision });
    const request = submitRequest(employee, { processId: form.id, version: 1,
      answers: { kit: "Confidential answer" }, requestKey: randomUUID() });
    decideCase(manager, request.id, caseDetail(manager, request.id).events.at(-1)!.id, "approve", "Private note");
  }
  const tools = [
    { sourceId: "tool:recruitment", activity: "New" },
    { sourceId: "tool:employee-lifecycle", activity: "Onboarding tasks due before the start date" },
  ];
  assert.deepEqual(observe(owner), [...tools, { sourceId: `app:${form.id}:v1`, activity: "Approved" }]);
  assert.deepEqual(observe(coordinator), tools);
  assert.deepEqual(observe(manager), []);
  assert.deepEqual(observe(employee), []);
  assert.deepEqual(observe(owner, "Translate invoices"), []);
  setDomainMember(owner, id, coordinator.id, null);
  assert.throws(() => observe(coordinator), /unavailable/);
});
