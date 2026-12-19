import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { accountByEmail, createAccount, type Role } from "../src/lib/accounts";
import { createAgent, requireActiveAgent, saveAgent } from "../src/lib/agents";
import { listDepartmentMaps } from "../src/lib/department-process-maps";
import { financeDetail } from "../src/lib/finance";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { employeeList } from "../src/lib/organisation";
import { membershipContext, resourcePermissions } from "../src/lib/resource-permissions";
import { actionWorkspace, documentWorkspace, reviewDocumentVersion } from "../src/lib/team-tools";
import { createDomain, requestStatus, saveDefinition, setDomainMember, submitRequest } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

test("resource access reviews reflect the selected account without expanding the reviewer's own visibility", () => {
  function user(name: string, role: Role, managerEmail?: string) {
    const email = `${name.toLowerCase()}@permissions.invalid`;
    createAccount({ name, role, email, managerEmail, password: "Synthetic password only 123" });
    return accountByEmail(email)!;
  }
  const owner = user("Owner", "function_owner");
  const manager = user("Manager", "manager");
  const admin = user("Admin", "employee", manager.email);
  const member = user("Member", "employee", manager.email);
  const outsider = user("Outsider", "employee", manager.email);
  const appOwner = user("Reviewer", "hr");
  const department = createDomain(owner, "Operations");
  const other = createDomain(owner, "Other department");
  setDomainMember(owner, department.id, admin.id, "admin");
  setDomainMember(owner, department.id, member.id, "user", true);

  for (const templateId of ["action-tracker", "document-review", "document-registry", "finance-suite", "organisation-chart"]) {
    approveWorkspaceTemplate(owner, { templateId, domainId: department.id, newDomainName: "", proposalId: null });
  }
  const setup = { templateId: "contract-obligations", domainId: department.id, name: "Contract obligations", instructions: "" };
  const agent = createAgent(admin, setup);
  const fields = [{ key: "equipment", label: "Equipment", type: "text" as const, required: true, options: [] }];
  const process = { id: null, revision: 0, ownerId: appOwner.id, hrReviewerId: "", questions: [],
    draft: { name: "Equipment request", purpose: "Review equipment needs.", fields, escalation: null } };
  const published = saveDefinition(owner, process, true, department.id);
  const privateDraft = saveDefinition(owner, { ...process, draft: { ...process.draft, name: "Private draft" } }, false, department.id);
  const request = submitRequest(outsider, { processId: published.id, version: published.version!,
    requestKey: randomUUID(), answers: { equipment: "Synthetic chair request" } });

  function result(review: ReturnType<typeof resourcePermissions>, id: string, action: string) {
    const entry = review.resources.find((resource) => resource.id === id)?.checks.find((check) => check.action === action);
    assert.ok(entry, `${id} · ${action}`);
    return entry.result;
  }

  assert.throws(() => resourcePermissions(member, department.id), /unavailable/);
  assert.throws(() => resourcePermissions(admin, other.id), /unavailable/);
  assert.throws(() => resourcePermissions(admin, department.id, outsider.id), /unavailable/);
  assert.throws(() => membershipContext(member, department.id, member.id), /unavailable/);
  assert.throws(() => membershipContext(admin, other.id, member.id), /unavailable/);
  assert.equal(membershipContext(admin, department.id, outsider.id).person, null);
  assert.equal(membershipContext(admin, department.id, [member.id, outsider.id]).person, null);
  assert.equal(membershipContext(admin, department.id, member.id).person?.id, member.id);
  const context = membershipContext(owner, department.id, outsider.id);
  assert.equal(context.person?.id, outsider.id);
  assert.ok(context.tools.includes("finance-reports"));
  assert.ok(context.implicitAdmins.includes(owner.id));
  assert.doesNotMatch(JSON.stringify(context), /Synthetic chair request|Private draft/);
  const memberReview = resourcePermissions(admin, department.id, member.id);
  assert.deepEqual(memberReview.people.map(({ name }) => name), ["Admin", "Member", "Owner"]);
  assert.equal(memberReview.resources.some((resource) => resource.id === `app-${privateDraft.id}`), false);
  assert.doesNotMatch(JSON.stringify(memberReview), /@permissions\.invalid|Synthetic chair request/);
  assert.equal(memberReview.resources.filter((resource) => resource.id === "documents").length, 1);
  assert.equal(result(memberReview, "department-settings", "Organize apps owned by others"), "Allowed");
  assert.equal(result(memberReview, "department-settings", "Manage department roles and membership"), "Denied");
  assert.equal(result(memberReview, "action-tracker", "Read and create actions"), "Allowed");
  assert.doesNotThrow(() => actionWorkspace(member, department.id));
  assert.equal(result(memberReview, "documents", "Approve or return the current pending version"), "Denied");
  assert.equal(result(memberReview, "documents", "Run skills on current, unarchived documents"), "Allowed");
  assert.throws(() => reviewDocumentVersion(member, department.id, {}), /unavailable/);
  assert.equal(result(memberReview, "finance", "Read ledger, plan, spend, and close records"), "Allowed");
  assert.doesNotThrow(() => financeDetail(member, department.id));
  assert.equal(result(memberReview, `agent-${agent.id}`, "Upload sources and run the agent"), "Denied");
  assert.equal(result(memberReview, `agent-${agent.id}`, "Run supported skills on agent sources"), "Denied");
  assert.throws(() => requireActiveAgent(member, agent.id), /activate/);
  saveAgent(admin, agent.id, { expectedRevision: 1, name: setup.name, instructions: setup.instructions, activate: true });
  assert.equal(result(resourcePermissions(admin, department.id, member.id),
    `agent-${agent.id}`, "Upload sources and run the agent"), "Allowed");
  assert.equal(result(resourcePermissions(admin, department.id, member.id),
    `agent-${agent.id}`, "Run supported skills on agent sources"), "Allowed");
  assert.doesNotThrow(() => requireActiveAgent(member, agent.id));

  const outsideReview = resourcePermissions(owner, department.id, outsider.id);
  assert.equal(result(outsideReview, "process-maps", "Read and edit process maps"), "Denied");
  assert.throws(() => listDepartmentMaps(outsider, department.id), /unavailable/);
  assert.equal(result(outsideReview, "documents", "Read and download documents"), "Denied");
  assert.equal(result(outsideReview, "documents", "Run skills on current, unarchived documents"), "Denied");
  assert.equal(result(outsideReview, `agent-${agent.id}`, "Run supported skills on agent sources"), "Denied");
  assert.throws(() => documentWorkspace(outsider, department.id), /unavailable/);
  assert.equal(result(outsideReview, "directory", "View active people and reporting lines"), "Allowed");
  assert.equal(result(resourcePermissions(owner, department.id, owner.id), "directory", "Create and assign directory teams"), "Allowed");
  assert.equal(result(resourcePermissions(owner, department.id, admin.id), "directory", "Create and assign directory teams"), "Denied");
  assert.equal(employeeList(outsider).people.some((person) => person.email), false);
  assert.equal(result(outsideReview, `app-${published.id}`, "Submit a request"), "Allowed");
  assert.equal(result(outsideReview, "case-records", "Read a case"), "Conditional");
  assert.throws(() => requestStatus(admin, request.id), /unavailable/);
  assert.throws(() => requestStatus(owner, request.id), /unavailable/);
  assert.doesNotThrow(() => requestStatus(manager, request.id));

  const authorReview = resourcePermissions(owner, department.id, appOwner.id);
  assert.equal(result(authorReview, `app-${privateDraft.id}`, "Read and edit the draft"), "Allowed");
  assert.equal(result(authorReview, `app-${privateDraft.id}`, "Open the request form"), "Denied");
  assert.equal(result(authorReview, `app-${published.id}`, "Publish a valid draft"), "Denied");
});
