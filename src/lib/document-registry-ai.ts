import { Output } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import { runTracedAi } from "./ai-activity";
import { defaultAiModel } from "./ai-model-routing";
import { generateTracedText, traceAiSpan } from "./ai-model-trace";
import { aiModel } from "./ai-provider";
import { extractDocument } from "./document-input";
import { canSuggestRegistryDetails } from "./team-tools";
import { libraryToolManifest } from "./tool-manifests";
import { WorkflowError } from "./workflow";

const manifest = libraryToolManifest("document-registry");
const skill = manifest.skills.metadata;
export const registryMetadataPromptVersion = skill.prompt_version;
const suggestion = z.object({ title: z.string().trim().min(2).max(160).nullable(),
  referenceCode: z.string().trim().max(60).nullable(), category: z.string().trim().max(80).nullable(),
  reviewDueDate: z.iso.date().nullable(), description: z.string().trim().max(500).nullable(),
  question: z.string().trim().max(300).nullable() }).strict();

export async function suggestDocumentRegistryDetails(actor: Actor, domainId: string, file: File, signal: AbortSignal) {
  canSuggestRegistryDetails(actor, domainId);
  if (!(file instanceof File) || !file.size || file.size > manifest.imports.document.max_bytes)
    throw new WorkflowError("Choose a file under 5 MB.");
  const model = defaultAiModel();
  const { result, traceId } = await runTracedAi(actor, "document_details", domainId, async () => {
    const document = await traceAiSpan("read_source", async () => {
      const source = await extractDocument(file.name, Buffer.from(await file.arrayBuffer()));
      canSuggestRegistryDetails(actor, domainId);
      return source;
    });
    const { output } = await generateTracedText({ model: aiModel(model), output: Output.object({ schema: suggestion }),
      system: skill.instructions.join(" "),
      prompt: JSON.stringify({ filename: document.filename, text: document.text.slice(0, 20_000) }),
      abortSignal: signal, maxRetries: 0 });
    return traceAiSpan("check_draft", () => { canSuggestRegistryDetails(actor, domainId); return output; });
  }, { modelRoute: () => ({ model, guidance: null, promptVersion: registryMetadataPromptVersion }) });
  return { suggestion: result, traceId };
}
