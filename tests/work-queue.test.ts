import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { caseCsv } from "../src/lib/case-table";
import { addVariance, assignVariance, financeDetail, installFinance, resolveVariance } from "../src/lib/finance";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { createTeamAction } from "../src/lib/team-tools";
import { createDomain, listCases, saveDefinition, setDomainMember, submitRequest } from "../src/lib/workflow";
import { withWorkOrigin } from "../src/lib/work-navigation";
import { caseRowsForWork, filterAssignedWork, listAssignedWork, workDeadline, workFilterParams, workFilters, workReturn } from "../src/lib/work-queue";

process.env.WORKSHAPE_DB = ":memory:";

function user(name: string, role: Role, managerEmail?: string) {
  const email = `${name.toLowerCase()}@queue.invalid`;
  createAccount({ name, email, role, managerEmail, password: "Synthetic password only 123" });
  return accountByEmail(email)!;
}

test("the assigned queue scopes team work, case filters, and CSV to the actor", () => {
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

test("finance variance work follows its current assignee and department access", () => {
  const owner = user("FinanceOwner", "function_owner");
  const reviewer = user("FinanceReviewer", "employee");
  const outsider = user("FinanceOutsider", "employee");
  const finance = createDomain(owner, "Finance review");
  installFinance(owner, finance.id);
  setDomainMember(owner, finance.id, reviewer.id, "user");
  const id = addVariance(owner, finance.id, { period: "2026-11", account: "5100 Rent",
    costCenter: "HQ", confirmUnmatched: "yes", note: "Fictional rent question." });
  const queue = (actor: ReturnType<typeof user>) => listAssignedWork(actor, listCases(actor)).filter(({ kind }) => kind === "finance");
  assert.equal(queue(owner).length, 1);
  assert.deepEqual(queue(reviewer), []);
  assert.deepEqual(queue(outsider), []);
  assignVariance(owner, finance.id, id, reviewer.id);
  assert.deepEqual(queue(owner), []);
  const [assigned] = queue(reviewer);
  assert.equal(assigned.href, `/finance/${finance.id}?view=close&period=2026-11&variance=${id}#variance-${id}`);
  assert.doesNotMatch(JSON.stringify(assigned), /Fictional rent question/);
  assert.deepEqual(filterAssignedWork([assigned], workFilters({ kind: "finance", due: "overdue" }, true), [], new Map()), []);
  setDomainMember(owner, finance.id, reviewer.id, null);
  assert.deepEqual(queue(reviewer), []);
  assert.throws(() => financeDetail(reviewer, finance.id, "2026-11", undefined, id), /unavailable/);
  setDomainMember(owner, finance.id, reviewer.id, "user");
  resolveVariance(reviewer, finance.id, id, "Invoice reviewed.");
  assert.deepEqual(queue(reviewer), []);
});

test("work links retain known filters and record anchors, and due dates share the same seven-day window", () => {
  const origin = workReturn({ from: "assigned", return: "kind=finance&department=finance&q=rent&redirect=//example.invalid&view=history" });
  assert.equal(origin?.href, "/work?q=rent&kind=finance&department=finance");
  const link = new URL(withWorkOrigin("/finance/demo?view=close#variance-case", origin?.origin), "http://localhost");
  assert.equal(link.searchParams.get("view"), "close");
  assert.equal(link.searchParams.get("return"), "q=rent&kind=finance&department=finance");
  assert.equal(link.hash, "#variance-case");
  assert.equal(workReturn({ from: "//example.invalid" }), undefined);
  assert.equal(workReturn({ from: "home", return: "kind=finance" })?.href, "/");
  const today = "2026-12-13";
  assert.equal(workDeadline(undefined, today), "undated");
  assert.equal(workDeadline("2026-12-12", today), "overdue");
  assert.equal(workDeadline("2026-12-13", today), "today");
  assert.equal(workDeadline("2026-12-19", today), "upcoming");
  assert.equal(workDeadline("2026-12-20", today), "later");
});
