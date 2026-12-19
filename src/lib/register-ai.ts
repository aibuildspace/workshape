import { Output } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import { runTracedAi } from "./ai-activity";
import { defaultAiModel } from "./ai-model-routing";
import { generateTracedText, traceAiSpan } from "./ai-model-trace";
import { aiModel } from "./ai-provider";
import { registerEntrySchema, registerScope } from "./team-tools";
import type { RegisterToolId } from "./tool-adapters";
import { libraryToolManifest } from "./tool-manifests";
import { WorkflowError } from "./workflow";

const suggestion = registerEntrySchema.extend({ evidence: z.string().trim().min(5).max(500) });
const outputSchema = z.object({ suggestions: z.array(suggestion).max(5) }).strict();
export type RegisterSuggestion = z.infer<typeof suggestion>;

export async function suggestRegisterEntries(actor: Actor, domainId: string, toolId: RegisterToolId, raw: unknown, signal: AbortSignal) {
  registerScope(actor, domainId, toolId);
  const notes = z.string().trim().min(5).max(12000).safeParse(raw);
  if (!notes.success) throw new WorkflowError("Enter 5 to 12,000 characters of notes.");
  const skill = libraryToolManifest(toolId).skills.extract;
  const model = defaultAiModel();
  const { result } = await runTracedAi(actor, "document_details", domainId, async () => {
    const { output } = await generateTracedText({
      model: aiModel(model), output: Output.object({ schema: outputSchema }),
      system: skill.instructions.join(" "), prompt: JSON.stringify({ notes: notes.data }),
      abortSignal: signal, maxRetries: 0,
    });
    return traceAiSpan("check_evidence", () => {
      registerScope(actor, domainId, toolId);
      const titles = new Set<string>();
      for (const item of output.suggestions) {
        if (!notes.data.includes(item.evidence))
          throw new WorkflowError("A quote did not match your notes. Try again or enter the details manually.", 502);
        const title = item.title.toLowerCase().replace(/\s+/g, " ");
        if (titles.has(title)) throw new WorkflowError("AI repeated an entry. Try again or enter the details manually.", 502);
        titles.add(title);
      }
      return output.suggestions;
    });
  }, { modelRoute: () => ({ model, guidance: null, promptVersion: skill.prompt_version }) });
  return result;
}
