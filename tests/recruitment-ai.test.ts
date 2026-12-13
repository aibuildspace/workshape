import assert from "node:assert/strict";
import test from "node:test";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { listAiActivities, getAiActivity } from "../src/lib/ai-activity";
import { traceTitle } from "../app/ai-activity/display";
import { suggestRecruitmentDesign, recruitmentDesignPromptVersion } from "../src/lib/recruitment-ai";
import { defaultRecruitmentDesign } from "../src/lib/recruitment-fields";
import { addRecruitmentCandidate, recruitmentCandidate, recruitmentDesign, saveRecruitmentRole } from "../src/lib/recruitment";
import { randomUUID } from "node:crypto";
import { sampleRecruitmentRole } from "../src/components/recruitment-presentation";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { createDomain, setDomainMember } from "../src/lib/workflow";
import { db } from "../src/lib/db";
import { setRecruitmentToolRole } from "../src/lib/tool-roles";
import { recruitmentToolManifest } from "../src/lib/tool-manifests";

process.env.WORKSHAPE_DB = ":memory:";
test("AI recruitment designs are private structured proposals and preserve manual drafts on failure", async (t) => {
  const oldKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = "synthetic-recruitment-provider-key";
  t.after(() => { if (oldKey === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = oldKey; });
  const account = (name: string, role: "function_owner" | "hr" | "employee") => {
    const email = `${name}@recruitment-ai.invalid`;
    createAccount({ name, email, role, password: "Synthetic recruitment AI password" }); return accountByEmail(email)!;
  };
  const owner = account("Owner", "function_owner"); const hr = account("Recruiter", "employee"); const member = account("Member", "employee");
  const domain = createDomain(owner, "Private recruiting department");
  approveWorkspaceTemplate(owner, { templateId: "recruitment", domainId: domain.id, newDomainName: "", proposalId: null });
  setDomainMember(owner, domain.id, hr.id, "user"); setDomainMember(owner, domain.id, member.id, "user");
  setRecruitmentToolRole(owner, domain.id, { userId: hr.id, role: "recruiter", revision: 0 });
  setRecruitmentToolRole(owner, domain.id, { userId: member.id, role: "hiring_manager", revision: 0 });
  const roleId = randomUUID(); const candidateId = randomUUID();
  saveRecruitmentRole(hr, domain.id, { id: roleId, revision: 0, draft: sampleRecruitmentRole });
  addRecruitmentCandidate(hr, domain.id, { id: candidateId, roleId, details: { name: "Private fictional candidate", email: "private-candidate@fixture.invalid",
    headline: "Private candidate headline", location: "Private candidate location", summary: "Private synthetic background that must not reach the model.", experience: "Private fictional experience." } });
  const initial = defaultRecruitmentDesign("Fictional Studio");
  let output: unknown = { design: { ...initial, accent: "navy", layout: "compact" }, rationale: "A restrained navy palette with a compact layout." };
  let requestBody = "";
  const provider = t.mock.method(globalThis, "fetch", async (_url: unknown, request: RequestInit) => {
    requestBody = String(request.body);
    return Response.json({ id: "recruitment_response", created_at: 1, model: "synthetic-recruitment-model", status: "completed",
      output: [{ id: "recruitment_message", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify(output), annotations: [] }] }],
      usage: { input_tokens: 100, output_tokens: 50, total_tokens: 150 } });
  });
  const input = { brief: "Make this refined, navy, and compact.", design: initial };
  const suggest = () => suggestRecruitmentDesign(hr, domain.id, input, AbortSignal.timeout(2_000));
  const result = await suggest();
  const providerRequest = JSON.parse(requestBody) as { input: { role: string; content: string | { text: string }[] }[] };
  const systemMessage = providerRequest.input.find(({ role }) => role === "system" || role === "developer");
  const instructions = typeof systemMessage?.content === "string" ? systemMessage.content : systemMessage?.content.map(({ text }) => text).join("");
  assert.equal(instructions, recruitmentToolManifest.skills.page_design.instructions.join(" "));
  assert.equal(result.design.accent, "navy");
  assert.equal(result.design.layout, "compact");
  for (const secret of [owner.email, hr.id, member.name, domain.name, candidateId, "private-candidate@fixture.invalid", "Private synthetic background", "Private fictional experience"])
    assert.equal(requestBody.includes(secret), false);
  assert.equal(recruitmentCandidate(hr, domain.id, candidateId).candidate.stage, "new");
  const latest = () => getAiActivity(hr, listAiActivities(hr).rows[0].id)!;
  assert.equal(latest().promptVersion, recruitmentDesignPromptVersion);
  assert.equal(traceTitle(latest()), "Recruitment page design");
  assert.equal(latest().status, "succeeded");
  const calls = provider.mock.callCount();
  await assert.rejects(suggestRecruitmentDesign(member, domain.id, input, AbortSignal.timeout(2_000)), /unavailable/);
  await assert.rejects(suggestRecruitmentDesign(hr, domain.id, { ...input, candidateId: member.id }, AbortSignal.timeout(2_000)), /Describe/);
  assert.equal(provider.mock.callCount(), calls);
  output = { design: { ...initial, sections: [initial.sections[0], initial.sections[0], initial.sections[2]] }, rationale: "Duplicate section proposal." };
  await assert.rejects(suggest(), /repeated/);
  assert.equal(latest().errorCategory, "validation");
  output = { design: { ...initial, html: "<script>bad</script>" }, rationale: "Executable markup is rejected." };
  await assert.rejects(suggest());
  assert.equal(latest().status, "failed");
  provider.mock.mockImplementation(async () => { throw new Error("synthetic private provider error"); });
  await assert.rejects(suggest());
  assert.equal(latest().errorCategory, "provider");
  delete process.env.OPENAI_API_KEY;
  await assert.rejects(suggest(), /not configured/);
  assert.deepEqual(recruitmentDesign(hr, domain.id).draft, defaultRecruitmentDesign(domain.name));
  process.env.OPENAI_API_KEY = "synthetic-recruitment-provider-key";
  provider.mock.mockImplementation(async () => {
    setDomainMember(owner, domain.id, hr.id, null);
    return Response.json({ id: "revoked_response", created_at: 1, model: "synthetic-recruitment-model", status: "completed",
      output: [{ id: "revoked_message", type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify({ design: initial, rationale: "Review this proposed design." }), annotations: [] }] }] });
  });
  await assert.rejects(suggest(), /unavailable/);
  assert.ok(latest().spans.some(({ kind, status }) => kind === "check_draft" && status === "failed"));
  assert.equal(db().prepare("SELECT COUNT(*) AS count FROM recruitment_designs").get()!.count, 0);
  assert.doesNotMatch(JSON.stringify(db().prepare("SELECT * FROM ai_activities").all()), /synthetic-recruitment-provider-key|refined, navy|private provider error|<script>/);
});
