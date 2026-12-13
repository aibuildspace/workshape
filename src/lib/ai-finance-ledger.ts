import { Output } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import { runTracedAi } from "./ai-activity";
import { aiModelRoute, runRoutedAi } from "./ai-model-routing";
import { generateTracedText, traceAiSpan } from "./ai-model-trace";
import { aiModel } from "./ai-provider";
import { financeLedgerEvidence, financeLedgerQuestionSchema, ledgerVarianceFingerprint, ledgerVarianceSource, requireFinanceLedgerAccess } from "./finance";
import { ledgerComparisons, type LedgerAnalysis } from "./finance-ledger-types";
import { WorkflowError } from "./workflow";
import { libraryToolManifest } from "./tool-manifests";

const analysisSkill = libraryToolManifest("finance-actuals").skills.analysis;
export const financeLedgerPromptVersion = analysisSkill.prompt_version;

const ledgerReply = z.object({
  status: z.enum(["answered", "needs_detail", "insufficient_evidence"]),
  answer: z.string().trim().min(1).max(1000),
  references: z.array(z.string()).max(5),
  investigationNotes: z.array(z.object({ reference: z.string(), note: z.string().trim().min(4).max(500) })).max(5),
});

export async function analyzeFinanceLedger(actor: Actor, domainId: string, input: unknown, signal: AbortSignal): Promise<LedgerAnalysis> {
  requireFinanceLedgerAccess(actor, domainId);
  const request = financeLedgerQuestionSchema.safeParse(input);
  if (!request.success) throw new WorkflowError("Choose a period and comparison, and enter a question of up to 600 characters.");
  const { question, ...scope } = request.data;
  const basis = financeLedgerEvidence(actor, domainId, scope);
  const { evidence, basisPeriod, scopeCount, hasPeriodPostings, evaluatedMissingComparison } = basis;
  if (!hasPeriodPostings) throw new WorkflowError("No ledger postings have been imported for this period. Choose a period with postings.", 422);
  if (!evidence.length) throw new WorkflowError("No ledger or comparison rows match this scope. Check the account and cost centre or clear a filter.", 422);

  const route = aiModelRoute("reasoning");
  let modelUsed = route.model;
  const { result, traceId } = await runTracedAi(actor, "chat", domainId, async () => {
    const { output } = await runRoutedAi(route, signal, async (model) => {
      modelUsed = model;
      const { output: reply } = await generateTracedText({
        model: aiModel(model),
        system: analysisSkill.instructions.join(" "),
        prompt: JSON.stringify({ question, period: scope.period, comparison: ledgerComparisons[scope.comparison], basisPeriod,
          scopeCount, rows: evidence }),
        output: Output.object({ schema: ledgerReply }),
        abortSignal: signal,
        maxOutputTokens: 2400,
        maxRetries: 0,
      });
      return reply;
    });
    return traceAiSpan("check_evidence", () => {
      requireFinanceLedgerAccess(actor, domainId);
      const rows = new Map(evidence.map((row) => [row.reference, row]));
      const cited = [...new Set(output.references)];
      if ((output.status === "answered" && !cited.length) || cited.some((reference) => !rows.has(reference)))
        throw new WorkflowError("AI returned evidence that could not be verified. Try again or view the ledger postings.", 502);
      const noteReferences = output.investigationNotes.map(({ reference }) => reference);
      if (new Set(noteReferences).size !== noteReferences.length || noteReferences.some((reference) =>
        !cited.includes(reference) || !ledgerVarianceSource(scope.comparison, basis, rows.get(reference))))
        throw new WorkflowError("AI returned investigation notes without matching evidence. Try again or view the ledger postings.", 502);
      const notes = new Map(output.investigationNotes.map(({ reference, note }) => [reference, note]));
      return { status: output.status, answer: output.answer, evidence: cited.map((reference) => {
        const row = rows.get(reference)!;
        const source = ledgerVarianceSource(scope.comparison, basis, row);
        return { ...row, varianceDraft: source ? { note: notes.get(reference) ?? null,
          fingerprint: ledgerVarianceFingerprint(domainId, { ...scope, account: row.account, costCenter: row.costCenter }, source) } : null };
      }) };
    });
  }, {
    evaluation: { promptVersion: financeLedgerPromptVersion, check: () => ({ reply: "passed", appLinks: "skipped", workspaceActions: "skipped" }) },
    modelRoute: () => ({ model: modelUsed, guidance: null }),
  });
  return { ...result, scope, basisPeriod, scopeCount, evaluatedCount: evidence.length,
    includedUnrecordedComparisons: evaluatedMissingComparison, traceId };
}
