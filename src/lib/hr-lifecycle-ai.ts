import { Output } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import { runTracedAi } from "./ai-activity";
import { aiModelRoute, runRoutedAi } from "./ai-model-routing";
import { generateTracedText, traceAiSpan } from "./ai-model-trace";
import { aiModel } from "./ai-provider";
import { requireLifecycleCoordinator } from "./hr-lifecycle";
import { checklistInput, checklistItem, starterChecklists } from "./hr-lifecycle-fields";
import { WorkflowError } from "./workflow";
import { lifecycleToolManifest } from "./tool-manifests";

const checklistSkill = lifecycleToolManifest.skills.checklist;
export const lifecycleChecklistPromptVersion = checklistSkill.prompt_version;
const draftSchema = z.object({ tasks: z.array(checklistItem).min(4).max(8) });

export async function suggestLifecycleChecklist(actor: Actor, domainId: string, raw: unknown, signal: AbortSignal) {
  requireLifecycleCoordinator(actor, domainId);
  const input = checklistInput.safeParse(raw);
  if (!input.success) throw new WorkflowError("Choose a transition type and work arrangement.");
  const route = aiModelRoute("fast");
  let modelUsed = route.model;
  const { result } = await runTracedAi(actor, "setup", domainId, () => runRoutedAi(route, signal, async (model) => {
    modelUsed = model;
    const { output } = await generateTracedText({
      model: aiModel(model),
      output: Output.object({ schema: draftSchema }),
      system: checklistSkill.instructions.join(" "),
      prompt: JSON.stringify({ ...input.data, starter: starterChecklists[input.data.kind] }),
      abortSignal: signal, maxRetries: 0, maxOutputTokens: 1000,
    });
    return traceAiSpan("check_draft", () => {
      requireLifecycleCoordinator(actor, domainId);
      const titles = new Set(output.tasks.map(({ title }) => title.replace(/\s+/g, " ").toLowerCase()));
      if (titles.size !== output.tasks.length)
        throw new WorkflowError("AI suggested duplicate tasks. Try again or continue with the starter tasks.", 502);
      return output;
    });
  }), { modelRoute: () => ({ model: modelUsed, guidance: null, promptVersion: lifecycleChecklistPromptVersion }) });
  return result.output;
}
