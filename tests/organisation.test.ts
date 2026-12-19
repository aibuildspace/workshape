import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { createDirectoryPerson, employeeList, employeeRecordHistory, listObjects, listTools, organisationChart,
  setDirectoryPersonArchived, updateDirectoryPerson, updateEmployeeRecord } from "../src/lib/organisation";
import { caseDetail, saveDefinition, submitRequest } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "manager" | "employee", managerEmail?: string) {
  const email = `${name}@org.invalid`;
  createAccount({ name, email, role, managerEmail, password: "Synthetic test account password" });
  return accountByEmail(email)!;
}

test("employee object and linked chart expose only directory fields to signed-in readers", () => {
  const admin = account("org-admin", "function_owner");
  const manager = account("org-manager", "manager");
  const employee = account("org-employee", "employee", manager.email);
  assert.equal(listObjects(employee)[0].id, "employees");
  assert.equal(listTools(employee)[0].objectId, "employees");
  assert.equal(organisationChart(employee).objectId, "employees");
  assert.equal(employeeList(employee).people.find((person) => person.id === admin.id)?.email, undefined);
  assert.equal(organisationChart(employee).people.find((person) => person.id === admin.id)?.email, undefined);
  assert.equal(employeeList(admin).people.find((person) => person.id === employee.id)?.email, employee.email);
  assert.throws(() => updateEmployeeRecord(employee, { personId: employee.id, expectedRevision: 1,
    jobTitle: "Analyst", department: "People", managerId: manager.id }), /Only the HR function owner/);
  assert.throws(() => employeeRecordHistory(employee, employee.id), /unavailable/);
});

test("reporting edits validate managers and cycles and keep existing case assignments", () => {
  const admin = account("chart-admin", "function_owner");
  const first = account("first-manager", "manager");
  const second = account("second-manager", "manager");
  const employee = account("chart-employee", "employee", first.email);
  const process = saveDefinition(admin, { id: null, revision: 0, ownerId: admin.id,
    hrReviewerId: "", questions: [], draft: { name: "Chart request", purpose: "Test route pinning.", escalation: null,
      fields: [{ key: "details", label: "Details", type: "text", required: true, options: [] }] } }, true);
  const input = { processId: process.id, version: 1, answers: { details: "Test" }, requestKey: randomUUID() };
  const previous = submitRequest(employee, input);
  assert.equal(caseDetail(employee, previous.id).assignedName, first.name);

  assert.throws(() => updateEmployeeRecord(admin, { personId: employee.id, expectedRevision: 1,
    jobTitle: "Analyst", department: "People", managerId: null }), /need a reporting manager/);
  assert.throws(() => updateEmployeeRecord(admin, { personId: employee.id, expectedRevision: 1,
    jobTitle: "Analyst", department: "People", managerId: admin.id }), /existing manager/);
  assert.throws(() => updateEmployeeRecord(admin, { personId: first.id, expectedRevision: 1,
    jobTitle: "Lead", department: "People", managerId: first.id }), /cycle/);
  assert.equal(updateEmployeeRecord(admin, { personId: first.id, expectedRevision: 1,
    jobTitle: "Lead", department: "People", managerId: second.id }).revision, 2);
  assert.throws(() => updateEmployeeRecord(admin, { personId: second.id, expectedRevision: 1,
    jobTitle: "", department: "", managerId: first.id }), /cycle/);
  assert.equal(updateEmployeeRecord(admin, { personId: employee.id, expectedRevision: 1,
    jobTitle: "Analyst", department: "People", managerId: second.id }).changed, true);
  assert.throws(() => updateEmployeeRecord(admin, { personId: employee.id, expectedRevision: 1,
    jobTitle: "Old", department: "People", managerId: second.id }), /updated by someone else/);
  assert.equal(employeeRecordHistory(admin, employee.id).length, 1);
  assert.equal(caseDetail(employee, previous.id).assignedName, first.name);
  const currentEmployee = accountByEmail(employee.email)!;
  const next = submitRequest(currentEmployee, { ...input, requestKey: randomUUID() });
  assert.equal(caseDetail(currentEmployee, next.id).assignedName, second.name);
});

test("directory-only people can be managed without accounts and archived safely", () => {
  const admin = account("directory-admin", "function_owner");
  const reader = account("directory-reader", "manager");
  const managerInput = { name: "Pat Example", jobTitle: "Team lead", department: "Operations",
    managerId: null, isManager: true };
  assert.throws(() => createDirectoryPerson(reader, managerInput), /Only the HR function owner/);
  const manager = createDirectoryPerson(admin, managerInput);
  const child = createDirectoryPerson(admin, { name: "Sam Example", jobTitle: "Specialist",
    department: "Operations", managerId: manager.id, isManager: false });
  assert.equal(employeeList(reader).people.find((person) => person.id === child.id)?.managerId, manager.id);
  assert.equal(employeeList(reader).people.find((person) => person.id === child.id)?.email, undefined);
  assert.equal(organisationChart(reader).people.find((person) => person.id === child.id)?.kind, "directory");
  assert.throws(() => updateDirectoryPerson(reader, { ...managerInput, personId: manager.id, expectedRevision: 1 }),
    /Only the HR function owner/);
  assert.throws(() => updateDirectoryPerson(admin, { ...managerInput, personId: manager.id,
    expectedRevision: 1, isManager: false }), /Reassign direct reports/);
  assert.throws(() => setDirectoryPersonArchived(admin, manager.id, 1, true), /Reassign direct reports/);
  assert.throws(() => updateDirectoryPerson(admin, { ...managerInput, personId: manager.id,
    expectedRevision: 1, managerId: manager.id }), /cycle/);
  assert.equal(updateDirectoryPerson(admin, { name: "Sam Updated", jobTitle: "Specialist",
    department: "Operations", managerId: null, isManager: false, personId: child.id,
    expectedRevision: 1 }).revision, 2);
  assert.throws(() => updateDirectoryPerson(admin, { name: "Stale", jobTitle: "Specialist",
    department: "Operations", managerId: null, isManager: false, personId: child.id,
    expectedRevision: 1 }), /updated by someone else/);
  assert.equal(setDirectoryPersonArchived(admin, manager.id, 1, true).changed, true);
  assert.equal(organisationChart(reader).people.some((person) => person.id === manager.id), false);
  assert.equal(employeeList(reader).people.some((person) => person.id === manager.id), false);
  assert.equal(employeeList(admin).people.find((person) => person.id === manager.id)?.archived, true);
  assert.throws(() => setDirectoryPersonArchived(reader, manager.id, 2, false), /Only the HR function owner/);
  assert.equal(setDirectoryPersonArchived(admin, manager.id, 2, false).changed, true);
  assert.equal(organisationChart(reader).people.some((person) => person.id === manager.id), true);
  assert.equal(employeeRecordHistory(admin, manager.id).length, 3);

  const later = createDirectoryPerson(admin, { name: "Jo Example", jobTitle: "Coordinator",
    department: "Operations", managerId: manager.id, isManager: false });
  assert.equal(setDirectoryPersonArchived(admin, later.id, 1, true).changed, true);
  assert.equal(setDirectoryPersonArchived(admin, manager.id, 3, true).changed, true);
  assert.equal(setDirectoryPersonArchived(admin, later.id, 2, false).changed, true);
  assert.equal(employeeList(admin).people.find((person) => person.id === later.id)?.managerId, null);
});

test("team names are reusable across record types and only an authorised save can create one", () => {
  const owner = account("team-owner", "function_owner");
  const manager = account("team-manager", "manager");
  const person = { name: "Team member", department: "  Service   Desk ", jobTitle: "",
    managerId: null, isManager: false };
  assert.throws(() => createDirectoryPerson({...manager, role: "function_owner"}, person), /HR function owner/);
  assert.ok(!employeeList(owner).teams.includes("Service Desk"));
  const record = createDirectoryPerson(owner, person);
  const edit = { personId: manager.id, expectedRevision: 1, jobTitle: "", department: "service desk", managerId: null };
  updateEmployeeRecord(owner, edit);
  assert.equal(organisationChart(manager).people.find(row => row.id === manager.id)?.department, "Service Desk");
  assert.equal(employeeList(owner).teams.filter(name => name.toLowerCase() === "service desk").length, 1);
  assert.throws(() => updateEmployeeRecord(owner, {...edit, department: "Stale team"}), /updated by someone else/);
  assert.ok(!employeeList(owner).teams.includes("Stale team"));
  updateEmployeeRecord(owner, {...edit, expectedRevision: 2, department: ""});
  updateDirectoryPerson(owner, {...person, personId: record.id, expectedRevision: 1, department: ""});
  assert.ok(employeeList(owner).teams.includes("Service Desk"));
  assert.deepEqual(employeeList(manager).teams, []);
  assert.equal(employeeRecordHistory(owner, record.id)[0].previousDepartment, "Service Desk");
});
