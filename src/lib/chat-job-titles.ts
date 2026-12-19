import { Output } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import type { ChatMessage } from "./ai-chat";
import type { aiModel } from "./ai-provider";
import { generateTracedText } from "./ai-model-trace";
import { titleTargets, type TitleDraft, type titleScope } from "./organisation";
import { WorkflowError } from "./workflow";

export const titleGuide = [
  "The signed-in user is the HR function owner and already has permission to edit job titles. Correct earlier statements to the contrary.",
  "For an instruction to create, suggest or assign job titles to existing staff, set titleRequest and leave analysis and all other actions empty. This creates an editable preview in chat. Only Apply job titles saves it.",
  "Set names to [] for the whole active Employee list, or exact full names supplied by the user for specific people. Set count to the requested number of staff, otherwise null. Never invent names. For a subset or filtered group without names, ask for their full names.",
  "If roles is ambiguous between job titles and access, clarify once. After 'job titles', 'make them up', or 'do that' referring to proposed titles, prepare the preview immediately. No need for responsibilities for suggestions. If permission to edit titles is requested, explain the existing access and prepare the pending preview.",
  "Use null for titleRequest for all other intents including access role assignments, approval workflows, how-to questions, or reporting. Chat cannot grant permissions.",
].join(" ");

export async function draftJobTitles(actor: Actor, scope: z.infer<typeof titleScope>, messages: readonly ChatMessage[],
  model: ReturnType<typeof aiModel>, signal: AbortSignal): Promise<{answer: string; draft?: TitleDraft}> {
  let targets;
  try {
    targets = titleTargets(actor, scope);
  } catch (error) {
    if (error instanceof WorkflowError) return {answer: error.message};
    throw error;
  }
  // Resolve identities locally. The provider only needs the count and what the user already supplied.
  const {output} = await generateTracedText({
    model, abortSignal: signal, maxRetries: 0,
    output: Output.object({schema: z.strictObject({titles: z.array(z.string().trim().min(1).max(100)).max(50)})}),
    system: "Draft one plain job title per person in order for human review. Return exactly count titles. Respect user-specified assignments and reuse previously proposed titles when requested. For unnamed staff use the order of the proposed list. For test or unspecified positions suggest a plausible mix of distinct professional titles. Never include names, instructions, numbering or access permissions.",
    prompt: JSON.stringify({count: targets.rows.length, names: scope.names,
      conversation: messages.map(({role, content}) => ({role, content}))}),
  });
  if (output.titles.length !== targets.rows.length)
    return {answer: "I couldn’t match one title to each employee. Please retry or edit the Employee list directly."};
  const rows = targets.rows.map((row,i) => ({...row, jobTitle: output.titles[i]}));
  return {answer: `You have permission to edit job titles. Review ${rows.length === 1 ? "this proposed title" : `these ${rows.length} proposed titles`}${targets.everyone ? " for the full Employee list" : ""} before applying.`,
    draft: {everyone: targets.everyone, rows}};
}
