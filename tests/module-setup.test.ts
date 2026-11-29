import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { db } from "../src/lib/db";
import { approveWorkspaceTemplate, moduleDetail, modulePlacements, saveSetupProposal,
  setModulePlacement } from "../src/lib/module-setup";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "employee") {
  const email = `${name}@modules.invalid`;
  createAccount({ email, name, role, password: "Synthetic test account password" });
  return accountByEmail(email)!;
}

test("a human can approve a tool template in a new or existing domain", () => {
  const owner = account("module-owner", "function_owner");
  const reader = account("module-reader", "employee");
  const proposalId = saveSetupProposal(owner, { templateId: "organisation-chart",
    suggestedDomainId: null, suggestedDomainName: "People", reason: "The chart fits.",
    question: "Should the Employee list be shared in People?" });
  assert.equal(modulePlacements(reader).length, 0);
  assert.throws(() => approveWorkspaceTemplate(reader, { templateId: "organisation-chart", domainId: null,
    newDomainName: "People", proposalId }), /no longer available/);
  const applied = approveWorkspaceTemplate(owner, { templateId: "organisation-chart", domainId: null,
    newDomainName: "People", proposalId });
  assert.equal(applied.changed, true);
  assert.deepEqual(moduleDetail(reader, applied.domainId).tools.map((item) => item.id), ["organisation-chart"]);
  assert.deepEqual(moduleDetail(reader, applied.domainId).objects.map((item) => item.id), ["employees"]);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM setup_events").get() as { n: number }).n, 1);
  assert.throws(() => approveWorkspaceTemplate(owner, { templateId: "organisation-chart", domainId: applied.domainId,
    newDomainName: "", proposalId }), /no longer available/);
  const repeated = approveWorkspaceTemplate(owner, { templateId: "organisation-chart", domainId: applied.domainId,
    newDomainName: "", proposalId: null });
  assert.equal(repeated.changed, false);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM setup_events").get() as { n: number }).n, 1);

  const other = createDomain(owner, "Operations");
  assert.equal(approveWorkspaceTemplate(owner, { templateId: "organisation-chart", domainId: other.id,
    newDomainName: "", proposalId: null }).changed, true);
  assert.equal(modulePlacements(reader).filter((module) => module.objectIds.includes("employees")).length, 2);
});

test("module admins can share resources; ordinary members cannot change placement", () => {
  const owner = account("placement-owner", "function_owner");
  const admin = account("placement-admin", "employee");
  const member = account("placement-member", "employee");
  const module = createDomain(owner, "Benefits");
  setDomainMember(owner, module.id, admin.id, "admin");
  setDomainMember(owner, module.id, member.id, "user");
  assert.throws(() => setModulePlacement(member, { domainId: module.id, kind: "object",
    resourceId: "employees", placed: true }), /unavailable/);
  assert.equal(setModulePlacement(admin, { domainId: module.id, kind: "tool",
    resourceId: "organisation-chart", placed: true }), true);
  assert.deepEqual(moduleDetail(member, module.id).objects.map((item) => item.id), ["employees"]);
  assert.throws(() => setModulePlacement(admin, { domainId: module.id, kind: "object",
    resourceId: "employees", placed: false }), /Remove the linked tool/);
  assert.equal(setModulePlacement(admin, { domainId: module.id, kind: "tool",
    resourceId: "organisation-chart", placed: false }), true);
  assert.equal(setModulePlacement(admin, { domainId: module.id, kind: "object",
    resourceId: "employees", placed: false }), true);
  assert.throws(() => approveWorkspaceTemplate(admin, { templateId: "organisation-chart", domainId: null,
    newDomainName: "Another", proposalId: null }), /Only the HR function owner/);
  assert.equal(approveWorkspaceTemplate(admin, { templateId: "organisation-chart", domainId: module.id,
    newDomainName: "", proposalId: null }).changed, true);
});

test("Finance template places every linked tool and object after human approval", () => {
  const owner = account("finance-template-owner", "function_owner");
  const outsider = account("finance-template-outsider", "employee");
  const proposalId = saveSetupProposal(owner, { templateId: "finance-suite", suggestedDomainId: null,
    suggestedDomainName: "Finance", reason: "Finance reporting fits this bundle.",
    question: "Should Finance receive these five tools and their objects?" });
  const applied = approveWorkspaceTemplate(owner, { templateId: "finance-suite", domainId: null,
    newDomainName: "Finance", proposalId });
  const detail = moduleDetail(owner, applied.domainId);
  assert.equal(detail.tools.filter((tool) => tool.id.startsWith("finance-")).length, 5);
  assert.equal(detail.objects.filter((object) => object.id.startsWith("finance-")).length, 4);
  assert.equal(moduleDetail(outsider, applied.domainId).tools.length, 0);
  assert.equal(approveWorkspaceTemplate(owner, { templateId: "finance-suite", domainId: applied.domainId,
    newDomainName: "", proposalId: null }).changed, false);
});
