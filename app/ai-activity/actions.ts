"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { isChatBenchmarkSuite, runChatBenchmark, type ChatBenchmarkTarget } from "@/lib/ai-chat-benchmark";
import { createChatEvaluationCase, type ChatEvaluationCaseRef } from "@/lib/ai-chat-evaluation-case";
import { followUpExperiment } from "@/lib/ai-chat-experiments";
import { changeChatPromptPilot } from "@/lib/ai-chat-prompt-pilot";
import { reviewChatRegression } from "@/lib/ai-chat-regression-review";
import { chatEvaluationHistoryLimit, chatGuidance, type AppDraftGuidance } from "@/lib/ai-activity-types";
import { setAiLearning } from "@/lib/ai-feedback";
import { requireActor } from "@/lib/web-auth";
import { WorkflowError } from "@/lib/workflow";

export async function updateFeedbackLearning(_state: { error?: string }, form: FormData) {
  const actor = await requireActor();
  const kind = form.get("kind");
  const enabled = form.get("enabled");
  if ((kind !== "app_draft" && kind !== "chat") || (enabled !== "true" && enabled !== "false"))
    return { error: "Choose an activity and whether to use its feedback." };
  setAiLearning(actor, kind, enabled === "true");
  revalidatePath("/ai-activity");
  return {};
}

export async function compareChatGuidance(_state: { error?: string; saved?: boolean }, form: FormData):
  Promise<{ error?: string; saved?: boolean }> {
  const actor = await requireActor();
  const guidance = form.get("guidance");
  if (typeof guidance !== "string" || !Object.hasOwn(chatGuidance, guidance))
    return { error: "Choose a guidance area for the comparison." };
  const routing = form.get("routing") ?? "default";
  const experiment = form.get("experiment") || undefined;
  if ((routing !== "default" && routing !== "live") || (experiment !== undefined && experiment !== followUpExperiment.id))
    return { error: "Choose a valid model routing mode and prompt option." };
  const suite = form.get("suite");
  const caseId = z.uuid().safeParse(form.get("caseId"));
  const target: ChatBenchmarkTarget | null = suite === "regression" ? { regressionCaseIds: form.getAll("regressionCaseId") } :
    suite === "saved" && caseId.success ? { caseId: caseId.data } : isChatBenchmarkSuite(suite) ? { suite } : null;
  if (!target) return { error: "Choose a benchmark suite or a saved case." };
  try {
    await runChatBenchmark(actor, guidance as AppDraftGuidance, target, form.get("judge") === "jev", { routing, experiment });
    revalidatePath("/ai-activity");
    return { saved: true };
  } catch (error) {
    if (error instanceof WorkflowError) return { error: error.message };
    console.error("Workshape chat benchmark failed.");
    return { error: "Workshape could not save the comparison. Try again." };
  }
}

export async function saveChatEvaluationCase(_state: { error?: string; item?: ChatEvaluationCaseRef }, form: FormData):
  Promise<{ error?: string; item?: ChatEvaluationCaseRef }> {
  const actor = await requireActor();
  const users = form.getAll("earlierUser");
  const assistants = form.getAll("earlierAssistant");
  if (users.length !== assistants.length || users.length > chatEvaluationHistoryLimit)
    return { error: "Enter both fictional messages in each earlier exchange, up to three exchanges." };
  try {
    const item = createChatEvaluationCase(actor, { ...Object.fromEntries(form),
      history: users.map((user, index) => ({ user, assistant: assistants[index] })), expectedQuestion: form.get("expectedQuestion") || null });
    revalidatePath("/ai-activity");
    return { item };
  } catch (error) {
    if (error instanceof WorkflowError) return { error: error.message };
    console.error("Workshape could not create a chat evaluation case.");
    return { error: "Workshape could not save the evaluation case. Try again." };
  }
}

export async function saveRegressionReview(_state: { error?: string; saved?: boolean }, form: FormData):
  Promise<{ error?: string; saved?: boolean }> {
  const actor = await requireActor();
  try {
    reviewChatRegression(actor, Object.fromEntries(form));
    revalidatePath("/ai-activity");
    return { saved: true };
  } catch (error) {
    if (error instanceof WorkflowError) return { error: error.message };
    console.error("Workshape could not save a regression review.");
    return { error: "Workshape could not save the review. Try again." };
  }
}

export async function saveChatPromptPilot(_state: { error?: string; saved?: boolean }, form: FormData):
  Promise<{ error?: string; saved?: boolean }> {
  const actor = await requireActor();
  const intent = form.get("intent");
  const currentEventId = form.get("currentEventId");
  try {
    changeChatPromptPilot(actor, intent === "approve" ?
      { intent, currentEventId, runId: form.get("runId"), reviewId: form.get("reviewId") } : { intent, currentEventId });
    revalidatePath("/ai-activity");
    return { saved: true };
  } catch (error) {
    if (error instanceof WorkflowError) return { error: error.message };
    console.error("Workshape could not save a chat prompt pilot decision.");
    return { error: "Workshape could not save your prompt pilot decision. Try again." };
  }
}
