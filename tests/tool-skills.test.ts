import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { getAiActivity, listAiActivities } from "../src/lib/ai-activity";
import { analyzeFinanceLedger, financeLedgerPromptVersion } from "../src/lib/ai-finance-ledger";
import { db } from "../src/lib/db";
import { registryMetadataPromptVersion, suggestDocumentRegistryDetails } from "../src/lib/document-registry-ai";
import { approveFinanceVersion, createFinanceVersion, financeLedgerEvidence, importLedger, submitFinanceVersion } from "../src/lib/finance";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { addDocumentVersion } from "../src/lib/team-tools";
import { libraryToolManifest } from "../src/lib/tool-manifests";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { displaySpans } from "../app/ai-activity/trace-hierarchy";
import { traceFailureTarget, traceValidationMessage } from "../app/ai-activity/trace-failure";

process.env.WORKSHAPE_DB = ":memory:";
function account(name: string, role: "function_owner" | "employee") {
  const email = `${name}@tool-skills.invalid`;
  createAccount({ name, email, role, password: "Synthetic manifest skill password" }); return accountByEmail(email)!;
}
function response(output: unknown) {
  return Response.json({ id: "fixture-response", created_at: 1, model: "synthetic-tool-skills", status: "completed",
    output: [{ id: "fixture-message", type: "message", role: "assistant", status: "completed",
      content: [{ type: "output_text", text: JSON.stringify(output), annotations: [] }] }],
    usage: { input_tokens: 80, output_tokens: 40, total_tokens: 120 } });
}
function systemInstructions(body: string) {
  const input = (JSON.parse(body) as { input: { role: string; content: string | { text: string }[] }[] }).input;
  const message = input.find(({ role }) => role === "system" || role === "developer");
  return typeof message?.content === "string" ? message.content : message?.content.map(({ text }) => text).join("");
}

test("YAML-backed ledger skill validates evidence, preserves manual work and rejects revoked access", async (t) => {
  const previous = process.env.OPENAI_API_KEY; process.env.OPENAI_API_KEY = "synthetic-finance-skill-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const owner = account("finance-owner", "function_owner"), member = account("finance-member", "employee"), outsider = account("finance-outsider", "employee");
  const domain = createDomain(owner, "Fictional ledger skill");
  approveWorkspaceTemplate(owner, { templateId: "finance-suite", domainId: domain.id, newDomainName: "", proposalId: null });
  setDomainMember(owner, domain.id, member.id, "user");
  importLedger(owner, domain.id, "ledger.csv", "journal,period,account,cost_center,description,debit,credit\nJ1,2026-11,TRAVEL,OPS,Private journal narrative,100,0\nJ1,2026-11,CASH,OPS,Private journal narrative,0,100\n");
  const version = createFinanceVersion(member, domain.id, "budget", "Fictional budget", "period,account,cost_center,amount\n2026-11,TRAVEL,OPS,80\n2026-11,CASH,OPS,-80\n");
  submitFinanceVersion(member, domain.id, version.id); approveFinanceVersion(owner, domain.id, version.id);
  const scope = { period: "2026-11", comparison: "budget" as const };
  const reference = financeLedgerEvidence(member, domain.id, scope).evidence[0].reference;
  let output: unknown = { status: "answered", answer: `Review ${reference} for the observed difference.`, references: [reference], investigationNotes: [{ reference, note: "Check the posting period and cost centre coding." }] };
  let body = "";
  const provider = t.mock.method(globalThis, "fetch", async (_url: unknown, request: RequestInit) => { body = String(request.body); return response(output); });
  const suggest = () => analyzeFinanceLedger(member, domain.id, { ...scope, question: "What should I investigate?" }, AbortSignal.timeout(2000));
  const result = await suggest();
  assert.equal(result.status, "answered"); assert.equal(result.evidence[0].reference, reference);
  assert.equal(systemInstructions(body), libraryToolManifest("finance-actuals").skills.analysis.instructions.join(" "));
  for (const privateValue of [owner.email, member.email, outsider.id, "Private journal narrative"]) assert.equal(body.includes(privateValue), false);
  const latest = () => getAiActivity(member, listAiActivities(member).rows[0].id)!;
  assert.equal(latest().promptVersion, financeLedgerPromptVersion);
  assert.ok(latest().spans.some(({ kind, status }) => kind === "check_evidence" && status === "succeeded"));
  const calls = provider.mock.callCount();
  await assert.rejects(analyzeFinanceLedger(outsider, domain.id, { ...scope, question: "Read this ledger" }, AbortSignal.timeout(2000)), /unavailable/);
  assert.equal(provider.mock.callCount(), calls);
  output = { status: "answered", answer: "An unverified row", references: ["invented-reference"], investigationNotes: [] };
  await assert.rejects(suggest(), /could not be verified/);
  assert.equal(traceFailureTarget(displaySpans(latest()), latest().errorCategory)?.kind, "check_evidence");
  assert.match(traceValidationMessage(latest())!, /source evidence/);
  for (const investigationNotes of [
    [{ reference: "invented-reference", note: "A note with no source evidence." }],
    [{ reference, note: "First note." }, { reference, note: "A duplicate note." }],
  ]) {
    output = { status: "answered", answer: `Review ${reference}.`, references: [reference], investigationNotes };
    await assert.rejects(suggest(), /notes without matching evidence/);
    assert.equal(traceFailureTarget(displaySpans(latest()), latest().errorCategory)?.kind, "check_evidence");
  }
  provider.mock.mockImplementation(async () => { throw new Error("private synthetic provider details"); });
  await assert.rejects(suggest()); assert.equal(latest().errorCategory, "provider");
  delete process.env.OPENAI_API_KEY; await assert.rejects(suggest(), /not configured/);
  process.env.OPENAI_API_KEY = "synthetic-finance-skill-key";
  provider.mock.mockImplementation(async () => {
    setDomainMember(owner, domain.id, member.id, null);
    return response({ status: "answered", answer: `Review ${reference}.`, references: [reference], investigationNotes: [] });
  });
  await assert.rejects(suggest(), /unavailable/);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM finance_variances WHERE domain_id = ?").get(domain.id)!.n, 0);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM finance_ledger_entries WHERE domain_id = ?").get(domain.id)!.n, 2);
});

test("registry skill returns reviewed metadata only and keeps manual intake available on failure", async (t) => {
  const previous = process.env.OPENAI_API_KEY; process.env.OPENAI_API_KEY = "synthetic-registry-skill-key";
  t.after(() => { if (previous === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = previous; });
  const owner = account("registry-owner", "function_owner"), member = account("registry-member", "employee"), outsider = account("registry-outsider", "employee");
  const domain = createDomain(owner, "Fictional registry skill");
  approveWorkspaceTemplate(owner, { templateId: "document-registry", domainId: domain.id, newDomainName: "", proposalId: null });
  setDomainMember(owner, domain.id, member.id, "user");
  const file = new File(["Fictional equipment guide. Reference FICTIONAL-001. Review this document on 2027-01-15."], "guide.txt", { type: "text/plain" });
  const valid = { title: "Fictional equipment guide", referenceCode: "FICTIONAL-001", category: null, reviewDueDate: "2027-01-15", description: "A fictional guide for testing.", question: null };
  let output: unknown = valid, body = "";
  const provider = t.mock.method(globalThis, "fetch", async (_url: unknown, request: RequestInit) => { body = String(request.body); return response(output); });
  const suggest = () => suggestDocumentRegistryDetails(member, domain.id, file, AbortSignal.timeout(2000));
  const result = await suggest(); assert.deepEqual(result.suggestion, valid);
  assert.equal(systemInstructions(body), libraryToolManifest("document-registry").skills.metadata.instructions.join(" "));
  const latest = () => getAiActivity(member, listAiActivities(member).rows[0].id)!;
  assert.equal(latest().promptVersion, registryMetadataPromptVersion);
  assert.ok(latest().spans.some(({ kind, status }) => kind === "read_source" && status === "succeeded"));
  const beforeUnreadable = provider.mock.callCount();
  await assert.rejects(suggestDocumentRegistryDetails(member, domain.id, new File(["not a PDF"], "broken.pdf"), AbortSignal.timeout(2000)), /valid PDF/);
  assert.equal(provider.mock.callCount(), beforeUnreadable);
  assert.equal(latest().status, "failed");
  assert.equal(traceFailureTarget(displaySpans(latest()), latest().errorCategory)?.kind, "read_source");
  assert.match(traceValidationMessage(latest())!, /source document could not be prepared/);
  assert.equal(latest().spans.some(({ kind }) => kind === "provider"), false);
  const calls = provider.mock.callCount();
  await assert.rejects(suggestDocumentRegistryDetails(outsider, domain.id, file, AbortSignal.timeout(2000)), /unavailable/);
  assert.equal(provider.mock.callCount(), calls);
  output = { ...valid, permissions: "public" }; await assert.rejects(suggest());
  provider.mock.mockImplementation(async () => { throw new Error("private synthetic registry provider details"); });
  await assert.rejects(suggest()); assert.equal(latest().errorCategory, "provider");
  delete process.env.OPENAI_API_KEY; await assert.rejects(suggest(), /not configured/);
  assert.equal(db().prepare("SELECT COUNT(*) AS n FROM review_documents WHERE domain_id = ?").get(domain.id)!.n, 0);
  const bytes = Buffer.from(await file.arrayBuffer());
  const manual = addDocumentVersion(member, domain.id, { documentId: null, expectedVersion: null, title: "Manual fictional guide", filename: file.name, mediaType: file.type, text: bytes.toString(), bytes });
  assert.ok(manual.id);
  process.env.OPENAI_API_KEY = "synthetic-registry-skill-key";
  provider.mock.mockImplementation(async () => { setDomainMember(owner, domain.id, member.id, null); return response(valid); });
  await assert.rejects(suggest(), /unavailable/);
  assert.ok(latest().spans.some(({ kind, status }) => kind === "check_draft" && status === "failed"));
  assert.doesNotMatch(JSON.stringify(db().prepare("SELECT * FROM ai_activities WHERE actor_id = ?").all(member.id)), /FICTIONAL-001|synthetic-registry-skill-key|private synthetic registry provider details/);
});
