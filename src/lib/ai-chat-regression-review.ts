import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { chatRegressionDecisions, type AppDraftGuidance, type ChatRegressionDecision } from "./ai-activity-types";
import { chatRegressionSuitePattern, getChatRegression } from "./ai-chat-benchmark";
import { db, transaction } from "./db";
import { WorkflowError } from "./workflow";

const pageSize = 8;
const reviewInput = z.object({
  runId: z.uuid(),
  decision: z.enum(Object.keys(chatRegressionDecisions) as ChatRegressionDecision[]),
  previousReviewId: z.union([z.uuid(), z.literal("")]),
});

export type RegressionReview = { id: string; decision: ChatRegressionDecision; createdAt: string };
type RegressionRunSummary = {
  id: string;
  model: string;
  promptVersion: string;
  suiteVersion: string;
  guidance: AppDraftGuidance;
  completedAt: string;
  caseCount: number;
  decision: ChatRegressionDecision | null;
};

export function listChatRegressionRuns(actor: Actor, requestedPage = 1) {
  const scope = "b.actor_id = ? AND b.completed_at IS NOT NULL AND b.suite_version GLOB ?";
  const total = (db().prepare(`SELECT COUNT(*) AS count FROM ai_chat_benchmarks b WHERE ${scope}`)
    .get(actor.id, chatRegressionSuitePattern) as { count: number }).count;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(pages, Math.max(1, requestedPage));
  const rows = db().prepare(`SELECT b.id, b.model, b.prompt_version AS promptVersion, b.suite_version AS suiteVersion,
    b.guidance, b.completed_at AS completedAt,
    json_array_length(b.results_json) AS caseCount,
    (SELECT r.decision FROM ai_chat_regression_reviews r WHERE r.run_id = b.id AND r.reviewer_id = b.actor_id
      ORDER BY r.rowid DESC LIMIT 1) AS decision
    FROM ai_chat_benchmarks b WHERE ${scope} ORDER BY b.started_at DESC, b.rowid DESC
    LIMIT ? OFFSET ?`).all(actor.id, chatRegressionSuitePattern, pageSize, (page - 1) * pageSize) as RegressionRunSummary[];
  return { rows, page, pages, total };
}

export function chatRegressionReviews(actor: Actor, runId: string) {
  return db().prepare(`SELECT r.id, r.decision, r.created_at AS createdAt
    FROM ai_chat_regression_reviews r JOIN ai_chat_benchmarks b ON b.id = r.run_id
    WHERE r.run_id = ? AND r.reviewer_id = ? AND b.actor_id = r.reviewer_id
      AND b.completed_at IS NOT NULL AND b.suite_version GLOB ?
    ORDER BY r.rowid DESC`).all(runId, actor.id, chatRegressionSuitePattern) as RegressionReview[];
}

export function reviewChatRegression(actor: Actor, input: unknown) {
  const parsed = reviewInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Choose a review decision for this regression run.", 400);
  const { runId, decision, previousReviewId } = parsed.data;
  transaction(() => {
    if (!getChatRegression(actor, runId)) throw new WorkflowError("Completed regression run not found.", 404);
    const [latest] = chatRegressionReviews(actor, runId);
    if (latest?.decision === decision) return;
    if ((latest?.id ?? "") !== previousReviewId) {
      throw new WorkflowError("This review changed in another tab. Reopen the run to see the latest decision.", 409);
    }
    db().prepare(`INSERT INTO ai_chat_regression_reviews (id, run_id, reviewer_id, decision, created_at)
      VALUES (?, ?, ?, ?, ?)`).run(randomUUID(), runId, actor.id, decision, new Date().toISOString());
  });
}
