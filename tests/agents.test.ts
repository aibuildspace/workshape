import assert from "node:assert/strict";
import test from "node:test";
import ExcelJS from "exceljs";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { agentDetail, agentExtractionContext, approveProposal, createAgent, listAgents, listPendingAgentReviews, listReturnedAgentFeedback, reviewProposal, reviseReturnedProposal, saveAgent, saveProposal,
  readSourceStructure, saveSource, sourceForAgent } from "../src/lib/agents";
import { contractObligationsSkill } from "../src/lib/agent-skills";
import { convertSourceFile, extractDocument } from "../src/lib/document-input";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { agentResourceCatalog } from "../src/lib/resource-links";

process.env.WORKSHAPE_DB = ":memory:";

function account(name: string, role: "function_owner" | "employee") {
  const email = `${name}@agent-tests.invalid`;
  createAccount({ email, name, role, password: "Synthetic test account password" });
  return accountByEmail(email)!;
}

test("contract agent setup, source access, and approval stay inside the department", () => {
  const owner = account("agent-owner", "function_owner");
  const admin = account("agent-admin", "employee");
  const member = account("agent-member", "employee");
  const colleague = account("agent-colleague", "employee");
  const outsider = account("agent-outsider", "employee");
  const domain = createDomain(owner, "Legal");
  setDomainMember(owner, domain.id, admin.id, "admin");
  setDomainMember(owner, domain.id, member.id, "user");
  setDomainMember(owner, domain.id, colleague.id, "user");
  const setup = { templateId: "contract-obligations", domainId: domain.id, name: "Contract obligations",
    instructions: "Extract only obligations stated explicitly in the source." };
  assert.throws(() => createAgent(member, setup), /unavailable/);
  const agent = createAgent(admin, setup);
  assert.equal(listAgents(outsider).length, 0);
  assert.throws(() => agentDetail(outsider, agent.id), /unavailable/);
  assert.equal(agentDetail(member, agent.id).status, "draft");
  assert.throws(() => saveAgent(member, agent.id, { expectedRevision: 1, name: setup.name,
    instructions: setup.instructions, activate: true }), /unavailable/);
  assert.throws(() => saveSource(member, agent.id, { filename: "contract.txt", mediaType: "text/plain",
    text: "Supplier must deliver by 2027-01-01.", bytes: Buffer.from("Supplier must deliver by 2027-01-01.") }), /activate/);
  assert.equal(saveAgent(admin, agent.id, { expectedRevision: 1, name: setup.name,
    instructions: setup.instructions, activate: true }).status, "active");
  assert.throws(() => saveAgent(admin, agent.id, { expectedRevision: 1, name: setup.name,
    instructions: setup.instructions, activate: true }), /changed/);
  const text = "Supplier must deliver by 2027-01-01.";
  const source = saveSource(member, agent.id, { filename: "contract.txt", mediaType: "text/plain", text,
    bytes: Buffer.from(text) });
  assert.throws(() => sourceForAgent(outsider, agent.id, source.id), /unavailable/);
  const legacy = sourceForAgent(admin, agent.id, source.id);
  assert.equal(legacy.filename, "contract.txt");
  assert.equal(readSourceStructure(legacy), null);
  assert.throws(() => agentExtractionContext(outsider, agent.id, source.id), /unavailable/);
  assert.deepEqual(agentExtractionContext(member, agent.id, source.id).structure,
    { kind: "document", version: 1, sections: [{ number: 1, text }] });
  assert.equal(agentExtractionContext(member, agent.id, source.id).skill, contractObligationsSkill);
  const item = { title: "Deliver goods", details: "Supplier must deliver goods.", dueDate: "2027-01-01",
    owner: "Supplier", evidence: text };
  const run = saveProposal(member, agent.id, source.id, [item], "manual");
  assert.equal(listPendingAgentReviews(admin)[0].pendingCount, 1);
  assert.equal(listPendingAgentReviews(member).length, 0);
  const returned = saveProposal(member, agent.id, source.id, [item], "manual");
  assert.throws(() => reviewProposal(member, agent.id, returned.id, "returned", "Needs more detail"), /unavailable/);
  assert.throws(() => reviewProposal(admin, agent.id, returned.id, "returned", "No"), /at least 5/);
  assert.equal(reviewProposal(admin, agent.id, returned.id, "returned", "Please clarify the delivery requirement.").outcome, "returned");
  assert.equal(agentDetail(member, agent.id).runs.find((item) => item.id === returned.id)?.reviewReason,
    "Please clarify the delivery requirement.");
  assert.equal(listReturnedAgentFeedback(member)[0].returnedCount, 1);
  assert.equal(listReturnedAgentFeedback(colleague).length, 0);
  assert.equal(agentDetail(colleague, agent.id).runs.find((item) => item.id === returned.id)?.isOwn, false);
  assert.throws(() => reviewProposal(admin, agent.id, returned.id, "rejected", "Duplicate proposal"), /already been handled/);
  assert.throws(() => approveProposal(admin, agent.id, returned.id, [item]), /already been handled/);
  const rejected = saveProposal(member, agent.id, source.id, [item], "ai");
  const attempts = agentDetail(admin, agent.id).runs;
  assert.equal(attempts.find((entry) => entry.id === rejected.id)?.skill_id, contractObligationsSkill.id);
  assert.equal(attempts.find((entry) => entry.id === rejected.id)?.skill_version, contractObligationsSkill.version);
  assert.equal(attempts.find((entry) => entry.id === run.id)?.skill_id, null);
  assert.equal(reviewProposal(admin, agent.id, rejected.id, "rejected", "This does not add a distinct obligation.").outcome, "rejected");
  assert.equal(listPendingAgentReviews(admin)[0].pendingCount, 1);
  assert.throws(() => approveProposal(member, agent.id, run.id, [item]), /unavailable/);
  assert.throws(() => approveProposal(admin, agent.id, run.id, [{ ...item, evidence: "Invented evidence" }]), /not in the uploaded file/);
  assert.equal(agentDetail(member, agent.id).obligations.length, 0);
  assert.equal(approveProposal(admin, agent.id, run.id, [item]).count, 1);
  assert.equal(agentDetail(member, agent.id).obligations.length, 1);
  saveProposal(member, agent.id, source.id, [item], "manual");
  assert.equal(listReturnedAgentFeedback(member).length, 0);
  assert.throws(() => approveProposal(admin, agent.id, run.id, [item]), /already been handled/);
  assert.throws(() => agentDetail(outsider, agent.id), /unavailable/);
});

test("a contributor can revise a returned proposal without closing other feedback on the same source", () => {
  const owner = account("revision-owner", "function_owner");
  const contributor = account("revision-contributor", "employee");
  const colleague = account("revision-colleague", "employee");
  const outsider = account("revision-outsider", "employee");
  const department = createDomain(owner, "Proposal revisions");
  setDomainMember(owner, department.id, contributor.id, "user");
  setDomainMember(owner, department.id, colleague.id, "user");
  const agent = createAgent(owner, { templateId: "contract-obligations", domainId: department.id,
    name: "Read terms", instructions: "" });
  saveAgent(owner, agent.id, { expectedRevision: 1, name: "Read terms", instructions: "", activate: true });
  const evidence = "The supplier must audit and report each month.";
  const source = saveSource(contributor, agent.id, { filename: "terms.txt", mediaType: "text/plain", text: evidence, bytes: Buffer.from(evidence) });
  const item = { title: "Run audit", details: "Complete a monthly audit.", evidence, dueDate: null, owner: null };
  const second = { ...item, title: "Submit report" };
  const returned = saveProposal(contributor, agent.id, source.id, [item, second], "manual");
  const other = saveProposal(contributor, agent.id, source.id, [second], "manual");
  reviewProposal(owner, agent.id, returned.id, "returned", "Clarify the audit steps.");
  reviewProposal(owner, agent.id, other.id, "returned", "Clarify the report owner.");
  const revisedItems = [{ ...item, details: "Complete the audit before preparing the report." }, second];
  assert.throws(() => reviseReturnedProposal(colleague, agent.id, returned.id, revisedItems), /unavailable/);
  assert.throws(() => reviseReturnedProposal(outsider, agent.id, returned.id, revisedItems), /unavailable/);
  assert.throws(() => reviseReturnedProposal(contributor, agent.id, returned.id, []), /1 to 25 obligations/);
  const revised = reviseReturnedProposal(contributor, agent.id, returned.id, revisedItems);
  const runs = agentDetail(contributor, agent.id).runs;
  const current = runs.find(({ id }) => id === revised.id);
  assert.equal(current?.source_id, source.id);
  assert.deepEqual(current?.proposal, revisedItems);
  assert.ok(runs.find(({ id }) => id === returned.id)?.addressedAt);
  assert.equal(runs.find(({ id }) => id === other.id)?.addressedAt, null);
  assert.deepEqual(runs.find(({ id }) => id === returned.id)?.proposal, [item, second]);
  assert.throws(() => reviseReturnedProposal(contributor, agent.id, returned.id, revisedItems), /no longer awaiting revision/);
  assert.equal(approveProposal(owner, agent.id, revised.id, revisedItems).count, 2);
});

test("agent setup applies chosen skill tools and placed resources", () => {
  const owner = account("setup-owner", "function_owner");
  const outsider = account("setup-outsider", "employee");
  const department = createDomain(owner, "Setup choices");
  approveWorkspaceTemplate(owner, { templateId: "organisation-chart", domainId: department.id,
    newDomainName: "", proposalId: null });
  const input = { templateId: "contract-obligations", domainId: department.id, name: "Read agreements",
    instructions: "", sourceTools: ["document"] as ("document" | "spreadsheet")[],
    objectIds: ["employees"], toolIds: ["organisation-chart"] };
  assert.throws(() => createAgent(outsider, input), /unavailable/);
  assert.throws(() => createAgent(owner, { ...input, toolIds: ["finance-actuals"] }), /department/);
  assert.throws(() => createAgent(owner, { ...input, sourceTools: [] }), /valid agent name|department/);
  const agent = createAgent(owner, input);
  const detail = agentDetail(owner, agent.id);
  assert.deepEqual(detail.sourceTools, ["document"]);
  const resources = agentResourceCatalog(owner, agent.id);
  assert.deepEqual(resources.tools.map((item) => item.id), ["organisation-chart"]);
  assert.deepEqual(resources.objects.map((item) => item.id).sort(), ["contracts", "employees", "obligations"]);
  saveAgent(owner, agent.id, { expectedRevision: 1, name: input.name, instructions: "", activate: true });
  assert.throws(() => saveSource(owner, agent.id, { filename: "terms.csv", mediaType: "text/csv", text: "A,B",
    bytes: Buffer.from("A,B"), structure: { kind: "spreadsheet", version: 1,
      sheets: [{ name: "CSV", rows: [{ number: 1, cells: ["A", "B"] }] }] } }), /unavailable/);
});

test("document ingestion accepts text and Excel and rejects unreadable files", async () => {
  assert.equal((await extractDocument("contract.txt", Buffer.from("The supplier shall report monthly."))).text,
    "The supplier shall report monthly.");
  const workbook = new ExcelJS.Workbook();
  workbook.addWorksheet("Terms").addRow(["Owner", "Obligation"]);
  workbook.getWorksheet("Terms")!.addRow(["Supplier", "Report monthly"]);
  const bytes = Buffer.from(await workbook.xlsx.writeBuffer());
  const extracted = await extractDocument("terms.xlsx", bytes);
  assert.match(extracted.text, /Supplier \| Report monthly/);
  const converted = await convertSourceFile("terms.xlsx", bytes);
  assert.equal(converted.text, extracted.text);
  assert.deepEqual(converted.structure, { version: 1, kind: "spreadsheet", sheets: [{ name: "Terms", rows: [
    { number: 1, cells: ["Owner", "Obligation"] }, { number: 2, cells: ["Supplier", "Report monthly"] },
  ] }] });
  const csv = 'Owner,Obligation\n007,"Report monthly, in writing"';
  const convertedCsv = await convertSourceFile("terms.csv", Buffer.from(csv));
  assert.equal(convertedCsv.text, csv);
  assert.deepEqual(convertedCsv.structure, { kind: "spreadsheet", version: 1, sheets: [{ name: "CSV", rows: [
    { number: 1, cells: ["Owner", "Obligation"] }, { number: 2, cells: ["007", "Report monthly, in writing"] },
  ] }] });
  const document = await convertSourceFile("contract.txt", Buffer.from("First clause.\n\nSecond clause."));
  assert.deepEqual(document.structure, { kind: "document", version: 1, sections: [
    { number: 1, text: "First clause." }, { number: 2, text: "Second clause." },
  ] });
  const agentOwner = account("converted-source-owner", "function_owner");
  const department = createDomain(agentOwner, "Converted sources");
  const agent = createAgent(agentOwner, { templateId: "contract-obligations", domainId: department.id,
    name: "Read structured contract", instructions: "" });
  saveAgent(agentOwner, agent.id, { expectedRevision: 1, name: "Read structured contract", instructions: "", activate: true });
  const saved = saveSource(agentOwner, agent.id, { ...converted, bytes });
  assert.deepEqual(agentExtractionContext(agentOwner, agent.id, saved.id).structure, converted.structure);
  const content = "BT /F1 12 Tf 72 720 Td (Supplier shall report monthly.) Tj ET";
  const objects = ["<< /Type /Catalog /Pages 2 0 R >>", "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`];
  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((body, index) => { offsets.push(Buffer.byteLength(pdf)); pdf += `${index + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = Buffer.byteLength(pdf);
  pdf += `xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((offset) =>
    `${String(offset).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  const convertedPdf = await convertSourceFile("contract.pdf", Buffer.from(pdf));
  assert.match(convertedPdf.text, /Supplier shall report monthly/);
  assert.equal(convertedPdf.structure.kind, "document");
  await assert.rejects(() => extractDocument("broken.pdf", Buffer.from("not a PDF")), /valid PDF/);
  await assert.rejects(() => extractDocument("scan.txt", Buffer.from("  ")), /No readable text/);
});
