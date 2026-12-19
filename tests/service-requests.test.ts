import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { caseCsv, caseRowsForView } from "../src/lib/case-table";
import { db } from "../src/lib/db";
import { resourcePermissions } from "../src/lib/resource-permissions";
import { processFileSchema } from "../src/lib/process";
import { listAssignedWork } from "../src/lib/work-queue";
import { assignProcessDomain, availableServiceForms, caseDetail, createDomain, decideCase, delegateCase, editableProcess,
  latestOpenRequestsByProcess, listCases, listManagedProcesses, listPublishedProcesses, managedProcessTrends,
  publishedProcess, requestForMcp, requestStatus, saveDefinition, serviceEditor, serviceResponderName,
  setAppTemplateInstalled, setDomainMember, submitRequest } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function person(name: string, role: Role = "employee", managerEmail?: string) {
  const email = name + "@service.invalid";
  createAccount({ name, email, role, managerEmail, password: "Fictional service password" });
  return accountByEmail(email)!;
}

function setup(tag: string) {
  const owner = person(tag + "-owner", "function_owner"), member = person(tag + "-member");
  const backup = person(tag + "-backup"), outsider = person(tag + "-outsider");
  const department = createDomain(owner, "Department " + tag);
  setDomainMember(owner, department.id, member.id, "user");
  setDomainMember(owner, department.id, backup.id, "admin");
  const install = { templateId: "service-requests", domainId: department.id, installed: true,
    processId: null, expectedRevision: null };
  const { id } = setAppTemplateInstalled(owner, install);
  const draft = editableProcess(owner, id);
  const configured = { ...draft, responderId: member.id, backupId: backup.id };
  const answers = { request_type: "Incident", summary: "Depot door jammed", urgency: "High",
    details: "Private note about the fictional lock", impact: "A team", location: "Depot", date: "2026-12-19" };
  const request = { processId: id, version: 1, answers, requestKey: randomUUID() };
  return { id, owner, member, backup, outsider, department, install, draft, configured, request, answers };
}

test("departments publish independent service routes and only participants see or act on a ticket", () => {
  const { id, owner, member, backup, outsider, department, install, draft, configured, request, answers } = setup("routing");
  const manager = person("routing-manager", "manager");
  const employee = person("routing-staff", "employee", manager.email);
  const other = createDomain(owner, "Another service department");
  assert.equal(draft.draft.service, true);
  assert.match(draft.draft.name, /Department routing/);
  assert.throws(() => publishedProcess(id), /unavailable/);
  assert.throws(() => saveDefinition(owner, draft, true), /responder/);
  assert.throws(() => saveDefinition(owner, { ...configured, responderId: outsider.id }, true), /current members/);
  assert.throws(() => saveDefinition(owner, { ...configured, backupId: member.id }, true), /different backup/);
  assert.throws(() => saveDefinition(owner, { ...configured, draft: { ...draft.draft, fields: draft.draft.fields.slice(1) } }, true), /Request type/);
  assert.throws(() => saveDefinition(owner, { ...configured, draft: { ...draft.draft, service: undefined } }, true), /Service requests/);
  assert.throws(() => saveDefinition(backup, configured, true), /owner/);
  assert.throws(() => serviceEditor(member, id), /unavailable/);
  assert.throws(() => assignProcessDomain(owner, id, other.id), /destination/);
  assert.throws(() => setAppTemplateInstalled(owner, install), /already installed/);
  const second = setAppTemplateInstalled(owner, { ...install, domainId: other.id });
  setDomainMember(owner, other.id, outsider.id, "user");
  saveDefinition(owner, { ...editableProcess(owner, second.id), responderId: outsider.id }, true);
  const saved = saveDefinition(owner, configured, false);
  assert.equal(saved.version, null);
  assert.equal(editableProcess(owner, id).backupId, backup.id);
  saveDefinition(owner, editableProcess(owner, id), true);
  const file = processFileSchema.parse({ format: "workshape-process", version: 1, definition: publishedProcess(id).definition });
  assert.ok(file.definition.service);
  assert.ok(!JSON.stringify(file).includes(member.id));
  assert.equal(serviceResponderName(employee, second.id, 1), outsider.name);
  assert.equal(serviceResponderName(employee, id, 1), member.name);
  assert.equal(serviceResponderName(member, id, 1), backup.name);
  assert.equal(serviceResponderName(outsider, second.id, 1), null);
  assert.ok(!availableServiceForms(outsider).has(second.id));
  assert.ok(availableServiceForms(outsider).has(id));
  assert.throws(() => submitRequest(outsider, { ...request, processId: second.id }), /No other responder/);
  const check = resourcePermissions(owner, department.id, outsider.id).resources.find((item) => item.id === "app-" + id)!;
  assert.equal(check.checks.find((item) => item.action === "Submit a request")?.result, "Allowed");
  for (const invalid of [{ request_type: "Other" }, { summary: " " }, { urgency: "Urgent" }, { responderId: backup.id }] as Record<string, string>[])
    assert.throws(() => submitRequest(employee, { ...request, answers: { ...answers, ...invalid } }));
  const ticket = submitRequest(employee, request);
  assert.deepEqual(submitRequest(employee, request), { id: ticket.id, created: false });
  assert.equal(requestStatus(employee, ticket.id).assignedName, member.name);
  assert.equal(requestStatus(member, ticket.id).status, "service_assigned");
  assert.equal(caseDetail(member, ticket.id).canDelegate, false);
  assert.throws(() => delegateCase(member, { caseId: ticket.id, expectedEvent: 1, delegateId: manager.id,
    expiresAt: new Date(Date.now() + 86400000).toISOString() }));
  assert.equal(requestForMcp(member, ticket.id).fields[1].value, answers.summary);
  assert.doesNotMatch(JSON.stringify([requestStatus(member, ticket.id), listCases(member)]), /jammed|fictional lock|Incident/);
  const rows = listCases(member, true);
  assert.equal(caseRowsForView(rows, { view: "assigned", query: "jammed", status: "all" }).length, 1);
  assert.match(listAssignedWork(member, rows).find((row) => row.id === ticket.id)!.detail, /Incident · High · Depot door jammed/);
  assert.doesNotMatch(caseCsv(rows), /jammed|fictional lock|Incident/);
  for (const denied of [owner, manager, backup, outsider]) {
    assert.ok(!caseCsv(listCases(denied, true)).includes(ticket.id));
    assert.throws(() => requestStatus(denied, ticket.id), /unavailable/);
    assert.throws(() => requestForMcp(denied, ticket.id), /unavailable/);
    assert.throws(() => decideCase(denied, ticket.id, 1, "resolve", "Done"), /unavailable/);
  }
  assert.equal(db().prepare("PRAGMA foreign_key_check").get(), undefined);
});

test("service actions follow the original assignee through clarification, republishing, pause and resolution", () => {
  const { id, owner, member, backup, outsider, department, install, configured, request, answers } = setup("progress");
  saveDefinition(owner, configured, true);
  const ticket = submitRequest(outsider, request).id;
  const assigned = caseDetail(member, ticket).events.at(-1)!.id;
  assert.throws(() => decideCase(member, ticket, assigned, "approve", ""), /unavailable/);
  assert.throws(() => decideCase(outsider, ticket, assigned, "resolve", "Done"), /not assigned/);
  const started = decideCase(member, ticket, assigned, "start", "Investigating").eventId;
  assert.throws(() => decideCase(member, ticket, assigned, "resolve", "Done"), /changed/);
  assert.throws(() => decideCase(member, ticket, started, "start", ""), /unavailable/);
  assert.throws(() => decideCase(member, ticket, started, "resolve", " "), /note/);
  const question = decideCase(member, ticket, started, "request_information", "Which entry?", undefined, "missing_detail");
  assert.equal(requestForMcp(outsider, ticket).availableAction?.expectedEvent, question.eventId);
  assert.equal(latestOpenRequestsByProcess(outsider).get(id)?.status, "needs_information");
  const v2 = saveDefinition(owner, { ...editableProcess(owner, id), responderId: backup.id, backupId: "" }, true);
  assert.equal(v2.version, 2);
  assert.equal(serviceResponderName(outsider, id, 2), backup.name);
  assert.throws(() => submitRequest(outsider, { ...request, requestKey: randomUUID() }), /latest form/);
  const routine = submitRequest(outsider, { ...request, version: 2, requestKey: randomUUID(),
    answers: { ...answers, request_type: "Service request", summary: "Request an extra key" } }).id;
  assert.equal(requestStatus(outsider, routine).assignedName, backup.name);
  assert.throws(() => caseDetail(member, routine), /unavailable/);
  assert.throws(() => caseDetail(backup, ticket), /unavailable/);
  decideCase(backup, routine, caseDetail(backup, routine).events.at(-1)!.id, "close", "Duplicate request.");
  const pause = { ...install, expectedRevision: v2.revision, processId: id, installed: false };
  setAppTemplateInstalled(owner, pause);
  assert.ok(!listPublishedProcesses().some((app) => app.id === id));
  assert.throws(() => publishedProcess(id), /unavailable/);
  assert.throws(() => submitRequest(outsider, { ...request, version: 2, requestKey: randomUUID() }), /unavailable/);
  assert.deepEqual(submitRequest(outsider, request), { id: ticket, created: false });
  const reply = decideCase(outsider, ticket, question.eventId, "respond", "North side", { ...answers, location: "North" });
  assert.equal(requestStatus(member, ticket).status, "in_progress");
  assert.equal(caseDetail(member, ticket).version, 1);
  assert.equal(caseDetail(member, ticket).events.at(-1)?.changes[0].after, "North");
  decideCase(member, ticket, reply.eventId, "resolve", "Repaired the latch.");
  assert.equal(requestStatus(outsider, ticket).status, "resolved");
  assert.equal(latestOpenRequestsByProcess(outsider).has(id), false);
  assert.deepEqual(caseDetail(outsider, ticket).events.map((event) => event.kind),
    ["Submitted", "Work started", "Information requested", "Information provided", "Resolved"]);
  const metrics = listManagedProcesses(owner).find((item) => item.id === id)!;
  assert.equal(metrics.activeCases, 0);
  assert.deepEqual(metrics.service, { assigned: 0, inProgress: 0, resolved: 1, closed: 1 });
  assert.deepEqual(managedProcessTrends(owner, id).steps.map((step) => step.key), ["service", "information"]);
  setAppTemplateInstalled(owner, { ...pause, installed: true });
  setDomainMember(owner, department.id, backup.id, null);
  assert.equal(serviceResponderName(outsider, id, 2), null);
  assert.throws(() => submitRequest(outsider, { ...request, version: 2, requestKey: randomUUID() }), /No other responder/);
  assert.equal(requestStatus(backup, routine).status, "closed");
});
