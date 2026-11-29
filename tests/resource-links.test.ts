import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { agentDetail, createAgent, saveAgent, saveProposal, saveSource } from "../src/lib/agents";
import { db } from "../src/lib/db";
import { approveWorkspaceTemplate, setModulePlacement } from "../src/lib/module-setup";
import { agentResourceCatalog, setAgentResourceLink, setToolObjectLink, toolObjectCatalog } from "../src/lib/resource-links";
import { createDomain, setDomainMember } from "../src/lib/workflow";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "employee" = "employee") {
  const email = `${name}@links.invalid`;
  createAccount({ email, name, role, password: "Synthetic test account password" });
  return accountByEmail(email)!;
}

test("department objects attach to tools and both apply to agents without widening access", () => {
  const owner = account("links-owner", "function_owner");
  const admin = account("links-admin");
  const member = account("links-member");
  const outsider = account("links-outsider");
  const domain = createDomain(owner, "Operations");
  setDomainMember(owner, domain.id, admin.id, "admin");
  setDomainMember(owner, domain.id, member.id, "user");
  approveWorkspaceTemplate(admin, { templateId: "organisation-chart", domainId: domain.id,
    newDomainName: "", proposalId: null });
  const agent = createAgent(admin, { templateId: "contract-obligations", domainId: domain.id,
    name: "Contract obligations", instructions: "Find obligations and quote the source text." });
  assert.deepEqual(agentResourceCatalog(member, agent.id).objects.map((item) => item.role), ["input", "output"]);
  assert.throws(() => agentResourceCatalog(outsider, agent.id), /unavailable/);
  assert.throws(() => toolObjectCatalog(outsider, domain.id), /unavailable/);
  assert.throws(() => setToolObjectLink(member, { domainId: domain.id, toolId: "organisation-chart",
    objectId: "contracts", attached: true }), /unavailable/);
  assert.equal(setToolObjectLink(admin, { domainId: domain.id, toolId: "organisation-chart",
    objectId: "contracts", attached: true }), true);
  assert.equal(setToolObjectLink(admin, { domainId: domain.id, toolId: "organisation-chart",
    objectId: "contracts", attached: true }), false);
  assert.deepEqual(toolObjectCatalog(admin, domain.id).tools[0].objects.map((item) => item.name), ["Contracts", "Employee list"]);
  assert.throws(() => setToolObjectLink(admin, { domainId: domain.id, toolId: "organisation-chart",
    objectId: "employees", attached: false }), /required/);
  assert.throws(() => setAgentResourceLink(member, { agentId: agent.id, kind: "tool",
    resourceId: "organisation-chart", attached: true }), /unavailable/);
  assert.equal(setAgentResourceLink(admin, { agentId: agent.id, kind: "tool",
    resourceId: "organisation-chart", attached: true }), true);
  const resources = agentResourceCatalog(member, agent.id);
  assert.deepEqual(resources.tools.map((item) => item.id), ["organisation-chart"]);
  assert.equal(resources.objects.find((item) => item.id === "employees")?.role, "reference");
  assert.equal(resources.objects.find((item) => item.id === "contracts")?.role, "input");
  saveAgent(admin, agent.id, { expectedRevision: 1, name: "Contract obligations",
    instructions: "Find obligations and quote the source text.", activate: true });
  const source = saveSource(member, agent.id, { filename: "terms.txt", mediaType: "text/plain",
    text: "links-member must review the contract.", bytes: Buffer.from("links-member must review the contract.") });
  const proposal = [{ title: "Review contract", details: "Review the terms.", dueDate: null,
    owner: "links-member", evidence: "links-member must review the contract." }];
  const run = saveProposal(member, agent.id, source.id, proposal, "manual");
  assert.deepEqual(agentDetail(member, agent.id).runs.find((item) => item.id === run.id)?.ownerChecks?.[0].matches
    .map((item) => item.name), ["links-member"]);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM agent_tool_runs WHERE run_id = ?")
    .get(run.id) as { n: number }).n, 1);
  assert.throws(() => agentDetail(outsider, agent.id), /unavailable/);
  assert.throws(() => setAgentResourceLink(admin, { agentId: agent.id, kind: "object",
    resourceId: "contracts", attached: false }), /required/);
  assert.throws(() => setAgentResourceLink(admin, { agentId: agent.id, kind: "object",
    resourceId: "employees", attached: false }), /Detach the linked tool/);
  assert.throws(() => setModulePlacement(admin, { domainId: domain.id, kind: "tool",
    resourceId: "organisation-chart", placed: false }), /Detach this tool from agents/);
  assert.equal(setAgentResourceLink(admin, { agentId: agent.id, kind: "tool",
    resourceId: "organisation-chart", attached: false }), true);
  assert.deepEqual(agentDetail(member, agent.id).runs.find((item) => item.id === run.id)?.ownerChecks?.[0].matches
    .map((item) => item.name), ["links-member"]);
  const later = saveProposal(member, agent.id, source.id, proposal, "manual");
  assert.equal(agentDetail(member, agent.id).runs.find((item) => item.id === later.id)?.ownerChecks, null);
  assert.equal(setAgentResourceLink(admin, { agentId: agent.id, kind: "object",
    resourceId: "employees", attached: false }), true);
  assert.equal(setToolObjectLink(admin, { domainId: domain.id, toolId: "organisation-chart",
    objectId: "contracts", attached: false }), true);
  assert.equal((db().prepare("SELECT COUNT(*) AS n FROM resource_link_events").get() as { n: number }).n, 6);
});
