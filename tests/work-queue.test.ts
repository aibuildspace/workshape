import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { caseCsv } from "../src/lib/case-table";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { createTeamAction } from "../src/lib/team-tools";
import { createDomain, listCases, saveDefinition, setDomainMember, submitRequest } from "../src/lib/workflow";
import { caseRowsForWork, filterAssignedWork, listAssignedWork, workFilterParams, workFilters } from "../src/lib/work-queue";

process.env.WORKSHAPE_DB = ":memory:";

test("the assigned queue scopes team work, case filters, and CSV to the actor", () => {
  function user(name: string, role: Role, managerEmail?: string) {
    const email = `${name.toLowerCase()}@queue.invalid`;
    createAccount({ name, email, role, managerEmail, password: "Synthetic password only 123" });
    return accountByEmail(email)!;
  }
  const owner = user("Owner", "function_owner");
  const reviewer = user("Reviewer", "manager");
  const requester = user("Requester", "employee", reviewer.email);
  const outsider = user("Outsider", "employee");
  const people = createDomain(owner, "People operations");
  const finance = createDomain(owner, "Finance");
  setDomainMember(owner, people.id, reviewer.id, "user");
  approveWorkspaceTemplate(owner, { templateId: "action-tracker", domainId: people.id, newDomainName: "", proposalId: null });
  const action = createTeamAction(owner, people.id, {
    title: "Prepare onboarding", details: "", assigneeId: reviewer.id, dueDate: "2026-12-11",
  });
  const app = saveDefinition(owner, { id: null, revision: 0, ownerId: owner.id, hrReviewerId: "", questions: [],
    draft: { name: "Equipment request", purpose: "Order a desk or chair.", escalation: null,
      fields: [{ key: "equipment", label: "Equipment", type: "text", required: true, options: [] }] } }, true, finance.id);
  const request = submitRequest(requester, { processId: app.id, version: app.version!,
    requestKey: randomUUID(), answers: { equipment: "Chair" } });

  const cases = listCases(reviewer);
  const departments = new Map([[people.id, people.name], [finance.id, finance.name]]);
  const assigned = listAssignedWork(reviewer, cases);
  assert.deepEqual(assigned.map((item) => item.id), [`action-${action.id}`, request.id]);
  const filters = workFilters({ kind: "action", department: people.id, due: "overdue", q: "People" }, true);
  assert.deepEqual(filters, workFilters(Object.fromEntries(workFilterParams(filters)), true));
  assert.deepEqual(caseRowsForWork(reviewer, cases, filters), []);
  assert.deepEqual(filterAssignedWork(assigned, filters, [], departments, "2026-12-12").map((item) => item.id),
    [`action-${action.id}`]);
  const caseFilters = workFilters({ kind: "case", department: finance.id, due: "undated", q: "Equipment" }, true);
  const selected = caseRowsForWork(reviewer, cases, caseFilters);
  assert.deepEqual(filterAssignedWork(assigned, caseFilters, selected, departments).map((item) => item.id), [request.id]);
  assert.match(caseCsv(selected), /Equipment request/);
  assert.doesNotMatch(caseCsv(selected), /Prepare onboarding/);
  assert.equal(caseRowsForWork(reviewer, cases, { ...caseFilters, department: people.id }).length, 0);
  assert.deepEqual(listAssignedWork(outsider, listCases(outsider)), []);
  assert.deepEqual(caseRowsForWork(outsider, listCases(outsider), caseFilters), []);
});
