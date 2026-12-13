import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { getAiActivity, listAiActivities } from "../src/lib/ai-activity";
import { aiModelRoute } from "../src/lib/ai-model-routing";
import { getAiApiKey } from "../src/lib/ai-provider";
import { lifecycleChecklistPromptVersion, suggestLifecycleChecklist } from "../src/lib/hr-lifecycle-ai";
import { lifecycleArrangements, lifecycleKinds } from "../src/lib/hr-lifecycle-fields";
import { approveWorkspaceTemplate } from "../src/lib/module-setup";
import { createDomain } from "../src/lib/workflow";

// Resolve the operator's provider configuration before starting a separate,
// in-memory workspace. No fixture accounts or traces enter the operator's DB.
async function main() {
  const args = process.argv.slice(2);
  if (args.includes("--help")) {
    console.log("Evaluate six synthetic HR checklists using the configured provider and model routing. Fixture records and traces stay in memory. Output includes synthetic task proposals for human review; passing contract checks does not establish task quality.");
    return;
  }
  if (args.length && !(args.length === 1 && args[0] === "--isolated")) throw new Error("Use --help for usage.");
  if (!args.includes("--isolated")) {
    const apiKey = getAiApiKey();
    if (!apiKey) throw new Error("AI is not configured. Add a provider key before running the live evaluation.");
    const route = aiModelRoute("fast");
    const child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(import.meta.url), "--isolated"], {
      stdio: "inherit", env: { ...process.env, WORKSHAPE_DB: ":memory:", OPENAI_API_KEY: apiKey,
        OPENAI_MODEL: route.fallback ?? route.model, OPENAI_FAST_MODEL: route.model },
    });
    process.exitCode = await new Promise<number>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code) => resolve(code ?? 1));
    });
    return;
  }
  process.env.WORKSHAPE_DB = ":memory:";
  createAccount({ name: "Fictional HR evaluator", email: "hr-evaluator@example.invalid", role: "function_owner",
    password: "Fictional evaluation password 2026" });
  const actor = accountByEmail("hr-evaluator@example.invalid")!;
  const department = createDomain(actor, "Fictional People department");
  approveWorkspaceTemplate(actor, {
    templateId: "employee-lifecycle", domainId: department.id, newDomainName: "", proposalId: null,
  });
  const results = [];
  for (const kind of lifecycleKinds) for (const arrangement of Object.keys(lifecycleArrangements)) {
    const previousTraceId = listAiActivities(actor).rows[0]?.id;
    const started = performance.now();
    let proposal;
    try {
      proposal = await suggestLifecycleChecklist(actor, department.id, { kind, arrangement }, AbortSignal.timeout(25_000));
    } catch { /* Report safe failure metadata from the trace, never provider errors. */ }
    const traceId = listAiActivities(actor).rows[0]?.id;
    const trace = traceId && traceId !== previousTraceId ? getAiActivity(actor, traceId) : null;
    results.push({ kind, arrangement, status: proposal ? "passed" : "failed", model: trace?.model ?? null,
      responseModels: trace?.spans.flatMap(({ provider }) => provider?.responseModel ? [provider.responseModel] : []) ?? [],
      durationMs: Math.round(performance.now() - started), errorCategory: trace?.errorCategory ?? null,
      trace: trace ? { id: trace.id, status: trace.status, promptVersion: trace.promptVersion,
        startedAt: trace.startedAt, durationMs: trace.durationMs, spans: trace.spans } : null,
      proposal: proposal ?? null });
  }
  console.log(JSON.stringify({ suite: "hr-checklists-v2", promptVersion: lifecycleChecklistPromptVersion,
    checks: ["4–8 tasks", "distinct normalized titles", "bounded integer day offsets"],
    review: "Review practical coverage, work arrangement fit, neutral wording, and human approval boundaries. Contract checks do not assess those qualities.",
    results }, null, 2));
  if (results.some(({ status }) => status !== "passed")) process.exitCode = 1;
}

main().catch(() => {
  console.error("HR checklist evaluation could not run. Check provider configuration and use --help for usage.");
  process.exitCode = 1;
});
