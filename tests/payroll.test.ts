import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { installFinance } from "../src/lib/finance";
import { approveWorkspaceTemplate, moduleDetail, setDepartmentTool } from "../src/lib/module-setup";
import { assignedPayrollWork, connectPayroll, createPayrollBatch, payrollBatch, payrollWorkspace, processPayrollPayment,
  submitPayrollBatch } from "../src/lib/payroll";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { libraryToolManifest } from "../src/lib/tool-manifests";
import { filterAssignedWork, listAssignedWork, workFilters } from "../src/lib/work-queue";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: Role = "employee") {
  const email = `${name}@payroll.invalid`;
  createAccount({ name, email, role, password: "Synthetic test account password" });
  return accountByEmail(email)!;
}

test("payroll batches keep the Finance destination, require independent review, and record one matching payment", () => {
  const owner = account("owner", "function_owner");
  const hr = account("payroll", "hr");
  const finance = account("finance");
  const otherFinance = account("other-finance");
  const member = account("finance-reader");
  const people = createDomain(owner, "People");
  const destination = createDomain(owner, "Finance");
  const other = createDomain(owner, "Other Finance");
  setDomainMember(owner, people.id, hr.id, "admin");
  setDomainMember(owner, destination.id, hr.id, "admin");
  setDomainMember(owner, destination.id, finance.id, "admin");
  setDomainMember(owner, destination.id, member.id, "user");
  setDomainMember(owner, other.id, otherFinance.id, "admin");
  installFinance(owner, destination.id);
  installFinance(owner, other.id);
  approveWorkspaceTemplate(owner, { templateId: "payroll-handoff", domainId: people.id, newDomainName: "", proposalId: null });
  const details = { payDate: "2026-12-11", payees: "12", amount: "12345.67" };
  assert.throws(() => createPayrollBatch(member, people.id, { ...details, sourceRef: "RUN-01" }), /unavailable/);
  assert.equal(moduleDetail(member, people.id).tools.some(({ id }) => id === "payroll-handoff"), false);
  const id = createPayrollBatch(hr, people.id, { ...details, sourceRef: "RUN-01" });
  assert.equal(createPayrollBatch(hr, people.id, { ...details, sourceRef: "run-01" }), id);
  assert.throws(() => createPayrollBatch(hr, people.id, { ...details, amount: "1", sourceRef: "RUN-01" }), /already recorded/);
  assert.throws(() => createPayrollBatch(hr, people.id, { ...details, sourceRef: "RUN-02", payees: "0" }), /positive/);
  assert.equal(payrollWorkspace(finance, "finance", destination.id).list.length, 0);
  assert.throws(() => payrollBatch(finance, "finance", destination.id, id), /unavailable/);
  assert.throws(() => submitPayrollBatch(hr, people.id, id, { ...details, revision: 1, send: true }), /Connect/);
  assert.throws(() => connectPayroll(hr, people.id, { financeId: destination.id, reviewerId: finance.id, revision: 0 }), /unavailable/);
  assert.equal(libraryToolManifest("payroll-handoff").forms.connection.audience, "function_owner");
  assert.throws(() => connectPayroll(owner, people.id, { financeId: destination.id, reviewerId: member.id, revision: 0 }), /administrator/);
  connectPayroll(owner, people.id, { financeId: destination.id, reviewerId: hr.id, revision: 0 });
  assert.throws(() => submitPayrollBatch(hr, people.id, id, { ...details, revision: 1, send: true }), /did not prepare or send/);
  connectPayroll(owner, people.id, { financeId: destination.id, reviewerId: finance.id, revision: 1 });
  assert.throws(() => connectPayroll(owner, people.id, { financeId: other.id, reviewerId: otherFinance.id, revision: 1 }), /changed/);
  submitPayrollBatch(hr, people.id, id, { ...details, revision: 1, send: true });
  assert.throws(() => setDepartmentTool(owner, { domainId: people.id, templateId: "payroll-handoff", installed: false }), /Resolve the payroll batches/);
  assert.throws(() => setDepartmentTool(finance, { domainId: destination.id, templateId: "finance-suite", installed: false }), /Resolve the payroll batches/);
  assert.equal(payrollBatch(finance, "finance", destination.id, id).netCents, 1234567);
  assert.equal(listAssignedWork(finance, []).find(({ kind }) => kind === "payroll")?.detail, "Review payroll batch");
  const queue = (actor: typeof finance, department: typeof destination) => filterAssignedWork(listAssignedWork(actor, []),
    workFilters({ kind: "payroll", department: department.id, due: "overdue", q: department.name }, true), [],
    new Map([[people.id, people.name], [destination.id, destination.name], [other.id, other.name]]), "2026-12-13");
  assert.deepEqual(queue(finance, destination).map(({ id }) => id), [`payroll-${id}`]);
  assert.deepEqual(queue(finance, other), []);
  setDomainMember(owner, destination.id, finance.id, null);
  assert.deepEqual(assignedPayrollWork(finance), []);
  assert.throws(() => payrollBatch(finance, "finance", destination.id, id), /unavailable/);
  assert.throws(() => processPayrollPayment(finance, destination.id, id, { action: "approve", revision: 2 }), /unavailable/);
  setDomainMember(owner, destination.id, finance.id, "admin");
  assert.throws(() => payrollWorkspace(member, "finance", destination.id), /unavailable/);
  assert.throws(() => payrollBatch(otherFinance, "finance", other.id, id), /unavailable/);
  assert.throws(() => processPayrollPayment(otherFinance, other.id, id, { action: "approve", revision: 2 }), /unavailable/);
  assert.throws(() => processPayrollPayment(hr, destination.id, id, { action: "approve", revision: 2 }), /Another Finance/);
  assert.throws(() => processPayrollPayment(finance, destination.id, id, {
    action: "record", revision: 2, paymentRef: "BANK01", paidDate: "2026-12-11", amount: details.amount,
  }), /changed/);
  processPayrollPayment(finance, destination.id, id, { action: "return", revision: 2, reason: "Check the final net total." });
  assert.equal(assignedPayrollWork(hr)[0]?.id, id);
  assert.deepEqual(queue(hr, people).map(({ id }) => id), [`payroll-${id}`]);
  assert.deepEqual(queue(finance, destination), []);
  connectPayroll(owner, people.id, { financeId: other.id, reviewerId: otherFinance.id, revision: 2 });
  submitPayrollBatch(hr, people.id, id, { ...details, amount: "12300.25", revision: 3, send: true });
  assert.equal(payrollWorkspace(otherFinance, "finance", other.id).list.length, 0);
  assert.equal(payrollBatch(finance, "finance", destination.id, id).netCents, 1230025);
  assert.throws(() => processPayrollPayment(finance, destination.id, id, { action: "approve", revision: 3 }), /changed/);
  processPayrollPayment(finance, destination.id, id, { action: "approve", revision: 4 });
  assert.equal(queue(finance, destination)[0]?.detail, "Record payroll payment");
  const paid = { action: "record", revision: 5, paymentRef: "BANK01", paidDate: "2026-12-11", amount: "12300.25" };
  assert.throws(() => processPayrollPayment(finance, destination.id, id, { ...paid, amount: "100" }), /match the approved/);
  processPayrollPayment(finance, destination.id, id, paid);
  assert.throws(() => processPayrollPayment(finance, destination.id, id, paid), /changed/);
  const settled = payrollWorkspace(hr, "payroll", people.id, id);
  assert.equal(settled.selected?.paymentRef, "BANK01");
  assert.deepEqual(settled.events.filter(({ action }) => action === "Sent to Finance").map(({ netCents }) => netCents), [1230025, 1234567]);
  assert.equal(assignedPayrollWork(finance).length, 0);
  assert.deepEqual(queue(finance, destination), []);

  connectPayroll(owner, people.id, { financeId: destination.id, reviewerId: finance.id, revision: 3 });
  const second = createPayrollBatch(hr, people.id, { ...details, sourceRef: "RUN-02" });
  submitPayrollBatch(hr, people.id, second, { ...details, revision: 1, send: true });
  processPayrollPayment(finance, destination.id, second, { action: "approve", revision: 2 });
  assert.throws(() => processPayrollPayment(finance, destination.id, second, {
    ...paid, revision: 3, paymentRef: "bank01", amount: details.amount,
  }), /reference is already recorded/);
});
