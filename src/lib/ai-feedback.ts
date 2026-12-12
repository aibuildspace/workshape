import type { Actor } from "./accounts";
import { appDraftGuidance, type AppDraftGuidance } from "./ai-activity-types";
import { db } from "./db";

export type AiLearningKind = "app_draft" | "chat";
export const feedbackWindowMs = 90 * 24 * 60 * 60 * 1000;

const learningTables = { app_draft: "ai_draft_learning", chat: "ai_chat_learning" } as const;

export type FeedbackSignal = {
  traceId: string;
  at: string;
  score: number | null;
  reason: string | null;
  blockedReference?: 0 | 1;
};

export function summarizeFeedback(signals: readonly FeedbackSignal[]) {
  const counts = new Map<AppDraftGuidance, number>();
  const evidence = signals.flatMap(({ traceId, at, score, reason, blockedReference }) => {
    const review = score !== null && score <= 3 && reason && Object.hasOwn(appDraftGuidance, reason)
      ? { score, reason: reason as AppDraftGuidance } : null;
    if (!review && !blockedReference) return [];
    const reasons = new Set<AppDraftGuidance>();
    if (blockedReference) reasons.add("accuracy");
    if (review) reasons.add(review.reason);
    for (const category of reasons) counts.set(category, (counts.get(category) ?? 0) + 1);
    return [{ traceId, at, review, blockedReference: Boolean(blockedReference) }];
  });
  const top = [...counts].sort((a, b) => b[1] - a[1])[0];
  const focus = top && top[1] >= 2 ? { reason: top[0], count: top[1] } : null;
  return { focus, evidence: focus ? evidence.filter(({ review, blockedReference }) =>
    review?.reason === focus.reason || (blockedReference && focus.reason === "accuracy")) : evidence };
}

export function aiLearningEnabled(actor: Actor, kind: AiLearningKind) {
  const entry = db().prepare(`SELECT enabled FROM ${learningTables[kind]} WHERE actor_id = ?`).get(actor.id) as
    { enabled: number } | undefined;
  return Boolean(entry?.enabled);
}

export function setAiLearning(actor: Actor, kind: AiLearningKind, enabled: boolean) {
  db().prepare(`INSERT INTO ${learningTables[kind]} (actor_id, enabled) VALUES (?, ?)
    ON CONFLICT(actor_id) DO UPDATE SET enabled = excluded.enabled`).run(actor.id, Number(enabled));
}

export function aiEvaluationGroups(actor: Actor, kind: AiLearningKind, model: string, promptVersion: string) {
  const checkColumn = kind === "chat" ? "chat_checks" : "draft_check";
  const passed = kind === "chat" ? `json_extract(chat_checks, '$.reply') = 'passed'
    AND json_extract(chat_checks, '$.appLinks') != 'failed'
    AND json_extract(chat_checks, '$.workspaceActions') != 'failed'` : "draft_check = 'passed'";
  return db().prepare(`SELECT guidance_reason AS guidance,
    COUNT(*) AS attempts, COUNT(${checkColumn}) AS checked,
    SUM(CASE WHEN ${passed} THEN 1 ELSE 0 END) AS passed,
    COUNT(CASE WHEN review_criteria IS NOT NULL THEN review_score END) AS reviewed,
    ROUND(AVG(CASE WHEN review_criteria IS NOT NULL THEN review_score END), 1) AS averageScore,
    COUNT(CASE WHEN review_criteria IS NULL THEN review_score END) AS earlierReviews,
    COUNT(review_outcome) AS outcomes,
    SUM(CASE WHEN review_outcome = 'used' THEN 1 ELSE 0 END) AS used
    FROM ai_activities WHERE actor_id = ? AND kind = ? AND model = ? AND prompt_version = ?
    GROUP BY guidance_reason ORDER BY guidance_reason`).all(actor.id, kind, model, promptVersion) as Array<{
      guidance: AppDraftGuidance | null; attempts: number; checked: number; passed: number;
      reviewed: number; averageScore: number | null; earlierReviews: number; outcomes: number; used: number;
    }>;
}
