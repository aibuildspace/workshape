import type { Actor } from "./accounts";
import { calibrationExamples } from "./ai-chat-calibration-fixtures";
import { assessSyntheticReply, chatJudgeAvailable, jevFailureLabels } from "./ai-chat-judge";
import { activeJevTuning } from "./ai-jev-tuning";
import { WorkflowError } from "./workflow";

export async function assessChatExample(actor: Actor, deadline: AbortSignal) {
  if (actor.role !== "function_owner") throw new WorkflowError("The scored example is available to the HR function owner.", 403);
  if (!chatJudgeAvailable()) throw new WorkflowError("Connect Jev on the server to assess the fictional example.", 503);

  const example = calibrationExamples("development").find(({ id, seededScore }) => id.startsWith("monitor-location-") && seededScore === 3)!;
  const { conversation, displayedReply } = example.state;
  const assessment = await assessSyntheticReply(example.state, deadline, activeJevTuning(actor));
  return {
    prompt: conversation.at(-1)!.content, reply: displayedReply.text, choices: displayedReply.choices,
    status: assessment.status,
    score: assessment.status === "scored" ? assessment.score : null,
    reason: assessment.status === "scored" && assessment.reason ? jevFailureLabels[assessment.reason] : null,
    calibrated: assessment.status !== "unavailable" && Boolean(assessment.tuningId),
  };
}

export type ChatAssessmentExample = Awaited<ReturnType<typeof assessChatExample>>;
