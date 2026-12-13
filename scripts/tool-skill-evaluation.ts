import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { getAiActivity, listAiActivities } from "../src/lib/ai-activity";
import type { AiSpanKind } from "../src/lib/ai-activity-types";
import { aiModelRoute, defaultAiModel } from "../src/lib/ai-model-routing";
import { getAiApiKey } from "../src/lib/ai-provider";
import { analyzeFinanceLedger, financeLedgerPromptVersion } from "../src/lib/ai-finance-ledger";
import { db } from "../src/lib/db";
import { registryMetadataPromptVersion, suggestDocumentRegistryDetails } from "../src/lib/document-registry-ai";
import { approveFinanceVersion, createFinanceVersion, importLedger, submitFinanceVersion } from "../src/lib/finance";
import { lifecycleChecklistPromptVersion, suggestLifecycleChecklist } from "../src/lib/hr-lifecycle-ai";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { recruitmentDesignPromptVersion, suggestRecruitmentDesign } from "../src/lib/recruitment-ai";
import { defaultRecruitmentDesign } from "../src/lib/recruitment-fields";
import { createDomain } from "../src/lib/workflow";

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === "--help") {
    console.log("Check the four implemented tool AI skills using synthetic input and the configured provider. Fixture records stay in memory. Prints JSON lines with output checks and metadata-only trace spans for later review. Checks requested design settings, evidence references, explicit metadata and absence of automatic saves. Passing does not establish general output quality.");
    return;
  }
  if (args.length && !(args.length === 1 && args[0] === "--isolated")) throw new Error("Use --help for usage.");
  if (!args.length) {
    const apiKey = getAiApiKey();
    if (!apiKey) throw new Error("Configure a provider before running the live tool checks.");
    const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(import.meta.url), "--isolated"], {
      stdio: "inherit", env: { ...process.env, WORKSHAPE_DB: ":memory:", OPENAI_API_KEY: apiKey,
        OPENAI_MODEL: defaultAiModel(), OPENAI_FAST_MODEL: aiModelRoute("fast").model, OPENAI_REASONING_MODEL: aiModelRoute("reasoning").model },
    });
    process.exitCode = await new Promise<number>((resolve, reject) => {
      child.once("error", reject); child.once("exit", (code) => resolve(code ?? 1));
    });
    return;
  }
  process.env.WORKSHAPE_DB = ":memory:";
  createAccount({ name: "Fictional tool evaluator", email: "tool-evaluator@example.invalid", role: "function_owner", password: "Fictional tool evaluation password 2026" });
  const actor = accountByEmail("tool-evaluator@example.invalid")!;
  const people = createDomain(actor, "Fictional People");
  const finance = createDomain(actor, "Fictional Finance");
  const operations = createDomain(actor, "Fictional Operations");
  for (const [templateId, domainId] of [["employee-lifecycle", people.id], ["recruitment", people.id], ["finance-suite", finance.id], ["document-registry", operations.id]])
    approveWorkspaceTemplate(actor, { templateId, domainId, newDomainName: "", proposalId: null });
  importLedger(actor, finance.id, "fictional.csv", "journal,period,account,cost_center,description,debit,credit\nJ1,2026-11,TRAVEL,OPS,Fictional travel,100,0\nJ1,2026-11,CASH,OPS,Fictional cash,0,100\n");
  const budget = createFinanceVersion(actor, finance.id, "budget", "Fictional budget", "period,account,cost_center,amount\n2026-11,TRAVEL,OPS,500\n2026-11,CASH,OPS,-500\n");
  submitFinanceVersion(actor, finance.id, budget.id); approveFinanceVersion(actor, finance.id, budget.id);
  const checks: { skill: string; version: string; span: AiSpanKind; run: () => Promise<void> }[] = [
    { skill: "HR checklist", version: lifecycleChecklistPromptVersion, span: "check_draft", run: async () => {
      const output = await suggestLifecycleChecklist(actor, people.id, { kind: "onboarding", arrangement: "remote" }, AbortSignal.timeout(25_000));
      assert.ok(output.tasks.length >= 4 && output.tasks.length <= 8);
    } },
    { skill: "Recruitment design", version: recruitmentDesignPromptVersion, span: "check_draft", run: async () => {
      const output = await suggestRecruitmentDesign(actor, people.id, { brief: "Use navy and a compact layout. Put experience first on private candidate profiles.",
        design: defaultRecruitmentDesign("Fictional studio") }, AbortSignal.timeout(25_000));
      assert.equal(output.design.accent, "navy"); assert.equal(output.design.layout, "compact"); assert.equal(output.design.profileSections[0].id, "experience");
    } },
    { skill: "Ledger analysis", version: financeLedgerPromptVersion, span: "check_evidence", run: async () => {
      const output = await analyzeFinanceLedger(actor, finance.id, { period: "2026-11", comparison: "budget", account: "TRAVEL", costCenter: "OPS",
        question: "How does recorded travel compare with budget and what should a reviewer check?" }, AbortSignal.timeout(25_000));
      assert.equal(output.status, "answered"); assert.equal(output.evidence.length, 1); assert.equal(output.evidence[0].actual, 10000);
    } },
    { skill: "Registry metadata", version: registryMetadataPromptVersion, span: "check_draft", run: async () => {
      const file = new File(["Fictional equipment guide. Reference: FICTIONAL-42. Category: Operations. Review this document on 2027-01-15. It explains equipment return coordination."], "fictional-guide.txt", { type: "text/plain" });
      const output = await suggestDocumentRegistryDetails(actor, operations.id, file, AbortSignal.timeout(25_000));
      assert.equal(output.suggestion.referenceCode, "FICTIONAL-42"); assert.equal(output.suggestion.reviewDueDate, "2027-01-15");
    } },
  ];
  for (const check of checks) {
    const previous = listAiActivities(actor).rows[0]?.id;
    const started = performance.now();
    let outputPassed = true;
    try { await check.run(); } catch { outputPassed = false; }
    const latestId = listAiActivities(actor).rows[0]?.id;
    const trace = latestId && latestId !== previous ? getAiActivity(actor, latestId) : null;
    const expectedSpans: AiSpanKind[] = ["generate", "provider", "validate_output", check.span,
      ...(check.skill === "Registry metadata" ? ["read_source" as const] : [])];
    const missingSpans = expectedSpans.filter((kind) => !trace?.spans.some((span) => span.kind === kind && span.status === "succeeded"));
    const tracePassed = trace?.status === "succeeded" && trace.promptVersion === check.version && !missingSpans.length;
    const passed = outputPassed && tracePassed;
    console.log(JSON.stringify({ skill: check.skill, status: passed ? "passed" : "failed", model: trace?.model ?? null,
      promptVersion: trace?.promptVersion ?? null, errorCategory: trace?.errorCategory ?? null, durationMs: Math.round(performance.now() - started),
      checks: { output: outputPassed ? "passed" : "failed", trace: tracePassed ? "passed" : "failed", missingSpans },
      trace: trace ? { startedAt: trace.startedAt, status: trace.status, durationMs: trace.durationMs, spans: trace.spans } : null }));
    if (!passed) process.exitCode = 1;
  }
  for (const table of ["hr_lifecycle_plans", "recruitment_designs", "recruitment_candidates", "finance_variances", "review_documents"])
    assert.equal(db().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n, 0, `${table} must not be saved by a proposal`);
}

main().catch(() => { console.error("Tool skill evaluation could not run. Check provider configuration and use --help for usage."); process.exitCode = 1; });
