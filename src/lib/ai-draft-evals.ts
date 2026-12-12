import type { Actor } from "./accounts";
import { runTracedAi } from "./ai-activity";
import { appDraftGuidance, type AppDraftCheck, type AppDraftGuidance } from "./ai-activity-types";
import { aiEvaluationGroups, aiLearningEnabled, feedbackWindowMs, setAiLearning, summarizeFeedback, type FeedbackSignal } from "./ai-feedback";
import { traceAiSpan } from "./ai-model-trace";
import { aiModelRoute, runRoutedAi } from "./ai-model-routing";
import { db } from "./db";
import { definitionSchema, type prepareAiDraft } from "./process";

const promptVersion = "app-draft-v1";

type PreparedDraft = ReturnType<typeof prepareAiDraft>;

export function appDraftCheck(draft: PreparedDraft): AppDraftCheck {
  if (!definitionSchema.safeParse(draft.process).success) return "invalid";
  return draft.questions.length ? "questions" : "passed";
}

export function setAppDraftLearning(actor: Actor, enabled: boolean) {
  setAiLearning(actor, "app_draft", enabled);
}

function recentGuidance(actor: Actor, model: string) {
  const since = new Date(Date.now() - feedbackWindowMs).toISOString();
  const reviews = db().prepare(`SELECT id AS traceId, COALESCE(reviewed_at, created_at) AS at, review_score AS score, review_reason AS reason
    FROM ai_activities WHERE actor_id = ? AND kind = 'app_draft' AND model = ? AND status = 'succeeded'
      AND review_score IS NOT NULL AND created_at >= ?
    ORDER BY reviewed_at DESC, rowid DESC LIMIT 12`).all(actor.id, model, since) as FeedbackSignal[];
  return summarizeFeedback(reviews);
}

export function appDraftEvaluation(actor: Actor) {
  const { model } = aiModelRoute("reasoning");
  const { focus, evidence } = recentGuidance(actor, model);
  return { model, enabled: aiLearningEnabled(actor, "app_draft"), focus: focus && { reason: focus.reason, reviews: focus.count }, evidence,
    groups: aiEvaluationGroups(actor, "app_draft", model, promptVersion) };
}

export async function runEvaluatedAppDraft(actor: Actor, resourceId: string | null,
  draft: (guidance: string | undefined, model: string) => Promise<PreparedDraft>,
  signal = AbortSignal.timeout(40_000)) {
  const route = aiModelRoute("reasoning");
  const learning = aiLearningEnabled(actor, "app_draft");
  let modelUsed = route.model;
  let guidance: AppDraftGuidance | null = null;
  const { result, traceId } = await runTracedAi(actor, "app_draft", resourceId, async () => {
    const { output } = await runRoutedAi(route, signal, async (model) => {
      modelUsed = model;
      guidance = learning ? recentGuidance(actor, model).focus?.reason ?? null : null;
      return draft(guidance ? appDraftGuidance[guidance] : undefined, model);
    });
    const draftCheck = await traceAiSpan("check_draft", () => appDraftCheck(output));
    return { ...output, draftCheck };
  }, { modelRoute: () => ({ model: modelUsed, guidance }),
    evaluation: { promptVersion, check: (result) => result.draftCheck } });
  return { ...result, traceId, guidance };
}
