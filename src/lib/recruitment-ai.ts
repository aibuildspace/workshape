import { Output } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import { runTracedAi } from "./ai-activity";
import { aiModelRoute, runRoutedAi } from "./ai-model-routing";
import { generateTracedText, traceAiSpan } from "./ai-model-trace";
import { aiModel } from "./ai-provider";
import { recruitmentDesignSchema, validRecruitmentDesign } from "./recruitment-fields";
import { requireRecruiter } from "./recruitment";
import { WorkflowError } from "./workflow";
import { recruitmentToolManifest } from "./tool-manifests";

const pageDesignSkill = recruitmentToolManifest.skills.page_design;
export const recruitmentDesignPromptVersion = pageDesignSkill.prompt_version;
export async function suggestRecruitmentDesign(actor: Actor, domainId: string, raw: unknown, signal: AbortSignal) {
  requireRecruiter(actor, domainId);
  const input = z.object({ brief: z.string().trim().min(5).max(1200), design: recruitmentDesignSchema }).strict().safeParse(raw);
  if (!input.success || !validRecruitmentDesign(input.data.design)) throw new WorkflowError("Describe the page style and check its three sections.");
  const route = aiModelRoute("reasoning");
  let modelUsed = route.model;
  const { result } = await runTracedAi(actor, "setup", domainId, () => runRoutedAi(route, signal, async (model) => {
    modelUsed = model;
    const { output } = await generateTracedText({ model: aiModel(model),
      output: Output.object({ schema: z.object({ design: recruitmentDesignSchema, rationale: z.string().trim().min(5).max(500) }).strict() }),
      system: pageDesignSkill.instructions.join(" "),
      prompt: JSON.stringify(input.data), abortSignal: signal, maxRetries: 0, maxOutputTokens: 1300,
    });
    return traceAiSpan("check_draft", () => {
      requireRecruiter(actor, domainId);
      if (!validRecruitmentDesign(output.design)) throw new WorkflowError("AI repeated a page section. Continue editing manually or try again.", 502);
      return output;
    });
  }), { modelRoute: () => ({ model: modelUsed, guidance: null, promptVersion: recruitmentDesignPromptVersion }) });
  return result.output;
}
