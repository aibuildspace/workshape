import { randomUUID } from "node:crypto";
import { APICallError, NoObjectGeneratedError, NoOutputGeneratedError } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import {
  aiActivityKinds, aiCriterionRatings, aiReviewReasons, type AiActivityKind, type AiCriterionRating, type AiReviewCriteria,
  type AiReviewOutcome, type AiReviewReason, type AiTraceSpan, type AiTraceStatus, type AppDraftCheck,
  type AppDraftGuidance, type ChatChecks, type LegacyAiModelCall,
} from "./ai-activity-types";
import { aiTraceContext } from "./ai-model-trace";
import { defaultAiModel } from "./ai-model-routing";
import { db } from "./db";
import { WorkflowError } from "./workflow";

type ErrorCategory = "provider" | "validation" | "other";
type TraceRow = {
  id: string; kind: AiActivityKind; model: string; status: AiTraceStatus; duration_ms: number;
  error_category: ErrorCategory | null; review_score: number | null; review_outcome: AiReviewOutcome | null;
  review_reason: AiReviewReason | null; created_at: string; reviewed_at: string | null;
  prompt_version: string | null; guidance_reason: AppDraftGuidance | null; draft_check: AppDraftCheck | null;
  started_at: string | null; model_calls: string | null; trace_spans: string | null; review_criteria: string | null;
  chat_turn: number | null; chat_turn_id: string | null;
  chat_checks: string | null;
  prompt_pilot_event_id: string | null;
};

const traceColumns = `id, kind, model, status, duration_ms, error_category, review_score, review_outcome, review_reason,
  created_at, reviewed_at, prompt_version, guidance_reason, draft_check, started_at, model_calls, trace_spans, review_criteria,
  chat_turn, chat_turn_id, chat_checks, prompt_pilot_event_id`;

type ChatTurn = { number: number; id?: string };

export function traceModel() {
  return defaultAiModel();
}

function recordActivity(input: {
  id: string; actorId: string; kind: AiActivityKind; resourceId: string | null; model: string;
  status: AiTraceStatus; startedAt: string; durationMs: number; spans: AiTraceSpan[]; errorCategory: ErrorCategory | null;
  promptVersion?: string; guidance?: AppDraftGuidance | null; draftCheck?: AppDraftCheck;
  promptPilotEventId?: string;
  chatTurn?: ChatTurn;
  chatChecks?: ChatChecks;
}) {
  try {
    db().prepare(`INSERT INTO ai_activities
      (id, actor_id, kind, resource_id, model, status, duration_ms, error_category, created_at, prompt_version,
        guidance_reason, draft_check, started_at, trace_spans, chat_turn, chat_turn_id, chat_checks, prompt_pilot_event_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(input.id, input.actorId, input.kind, input.resourceId,
        input.model, input.status, input.durationMs, input.errorCategory, new Date().toISOString(), input.promptVersion ?? null,
        input.guidance ?? null, input.draftCheck ?? null, input.startedAt, JSON.stringify(input.spans),
        input.chatTurn?.number ?? null, input.chatTurn?.id ?? null, input.chatChecks ? JSON.stringify(input.chatChecks) : null,
        input.promptPilotEventId ?? null);
    return input.id;
  } catch {
    console.error("Workshape AI activity recording failed.");
    return null;
  }
}

export async function runTracedAi<T>(actor: Actor, kind: AiActivityKind, resourceId: string | null,
  work: () => Promise<T>, options?: {
    evaluation?: { promptVersion: string; guidance?: AppDraftGuidance | null; check: (result: T) => AppDraftCheck | ChatChecks };
    chatTurn?: ChatTurn;
    modelRoute?: () => { model: string; guidance: AppDraftGuidance | null; promptVersion?: string; promptPilotEventId?: string };
  }): Promise<{ result: T; traceId: string | null }> {
  const evaluation = options?.evaluation;
  const trace = { started: performance.now(), parentId: 0, spans: [] as AiTraceSpan[] };
  const metadata = {
    id: randomUUID(), actorId: actor.id, kind, resourceId, model: traceModel(), startedAt: new Date().toISOString(),
    promptVersion: evaluation?.promptVersion, guidance: evaluation?.guidance,
    spans: trace.spans,
    chatTurn: kind === "chat" ? options?.chatTurn : undefined,
  };
  try {
    const result = await aiTraceContext.run(trace, work);
    const checks = evaluation?.check(result);
    const traceId = recordActivity({ ...metadata, ...options?.modelRoute?.(), status: "succeeded", errorCategory: null,
      draftCheck: typeof checks === "string" ? checks : undefined,
      chatChecks: typeof checks === "object" ? checks : undefined,
      durationMs: Math.round(performance.now() - trace.started) });
    return { result, traceId };
  } catch (error) {
    const invalidOutput = NoObjectGeneratedError.isInstance(error) || NoOutputGeneratedError.isInstance(error);
    const validation = error instanceof WorkflowError || invalidOutput;
    const lastProvider = trace.spans.findLast(({ kind: spanKind }) => spanKind === "provider");
    const errorCategory = validation ? "validation" :
      APICallError.isInstance(error) || lastProvider?.status === "failed" ? "provider" : "other";
    recordActivity({ ...metadata, ...options?.modelRoute?.(), status: "failed", errorCategory,
      chatChecks: kind === "chat" && evaluation && invalidOutput ?
        { reply: "failed", appLinks: "skipped", workspaceActions: "skipped" } : undefined,
      durationMs: Math.round(performance.now() - trace.started) });
    throw error;
  }
}

function activityFromRow(row: TraceRow) {
  const legacyCalls: LegacyAiModelCall[] = row.model_calls ? JSON.parse(row.model_calls) : [];
  const spans: AiTraceSpan[] = row.trace_spans ? JSON.parse(row.trace_spans) : legacyCalls.map(
    ({ offsetMs, durationMs, status, ...provider }, index) =>
      ({ id: index + 1, parentId: 0, kind: "provider", offsetMs, durationMs, status, provider }),
  );
  return {
    id: row.id, kind: row.kind, model: row.model, status: row.status, durationMs: row.duration_ms,
    errorCategory: row.error_category, reviewScore: row.review_score, reviewOutcome: row.review_outcome,
    reviewReason: row.review_reason, createdAt: row.created_at, reviewedAt: row.reviewed_at,
    promptVersion: row.prompt_version, guidance: row.guidance_reason, draftCheck: row.draft_check,
    promptPilotEventId: row.prompt_pilot_event_id,
    startedAt: row.started_at, spans, hasSpanTiming: row.trace_spans !== null || row.model_calls !== null,
    reviewCriteria: row.review_criteria === null ? null : JSON.parse(row.review_criteria) as AiReviewCriteria,
    chatTurn: row.chat_turn, chatTurnId: row.chat_turn_id,
    chatChecks: row.chat_checks === null ? null : JSON.parse(row.chat_checks) as ChatChecks,
  };
}

export type AiActivity = ReturnType<typeof activityFromRow>;

export function getAiActivity(actor: Actor, id: string) {
  const row = db().prepare(`SELECT ${traceColumns} FROM ai_activities WHERE actor_id = ? AND id = ?`)
    .get(actor.id, id) as TraceRow | undefined;
  return row ? activityFromRow(row) : null;
}

export type AiActivityFilters = {
  days?: 7 | 30;
  kind?: AiActivityKind;
  status?: AiTraceStatus;
  reviewed?: "reviewed" | "pending";
  id?: string;
  page?: number;
  sort?: "slowest";
};

export function listAiActivities(actor: Actor, filters: AiActivityFilters = {}) {
  const now = Date.now();
  const dayMs = 86_400_000;
  const historyDays = filters.days ?? 30;
  const historyStart = new Date(now - historyDays * dayMs);
  const conditions = ["actor_id = ?"];
  const values = [actor.id];
  if (filters.days) {
    conditions.push("created_at >= ?");
    values.push(historyStart.toISOString());
  }
  if (filters.kind) { conditions.push("kind = ?"); values.push(filters.kind); }
  if (filters.status) { conditions.push("status = ?"); values.push(filters.status); }
  if (filters.id) { conditions.push("id = ?"); values.push(filters.id); }
  if (filters.reviewed === "reviewed") conditions.push("review_score IS NOT NULL");
  if (filters.reviewed === "pending") conditions.push("status = 'succeeded' AND review_score IS NULL");
  const where = conditions.join(" AND ");
  const summary = db().prepare(`WITH ranked AS (
    SELECT status, review_score, review_outcome, review_criteria, duration_ms,
      ROW_NUMBER() OVER (ORDER BY duration_ms) AS position, COUNT(*) OVER () AS count
    FROM ai_activities WHERE ${where}
  )
  SELECT COUNT(*) AS attempts, COUNT(CASE WHEN status = 'succeeded' THEN 1 END) AS succeeded,
    ROUND(AVG(CASE WHEN position IN ((count + 1) / 2, (count + 2) / 2) THEN duration_ms END)) AS p50,
    MAX(CASE WHEN position = (count * 95 + 99) / 100 THEN duration_ms END) AS p95,
    COUNT(CASE WHEN review_criteria IS NOT NULL THEN review_score END) AS reviewed,
    AVG(CASE WHEN review_criteria IS NOT NULL THEN review_score END) AS score,
    COUNT(CASE WHEN review_criteria IS NULL THEN review_score END) AS olderReviews,
    COUNT(review_outcome) AS outcomes, COUNT(CASE WHEN review_outcome = 'used' THEN 1 END) AS used
  FROM ranked`).get(...values) as {
    attempts: number; succeeded: number; p50: number | null; p95: number | null; reviewed: number;
    score: number | null; olderReviews: number; outcomes: number; used: number;
  };
  const pageSize = 25;
  const pages = Math.max(1, Math.ceil(summary.attempts / pageSize));
  const page = Math.min(filters.page ?? 1, pages);
  const order = filters.sort === "slowest" ? "duration_ms DESC, created_at DESC, rowid DESC" : "created_at DESC, rowid DESC";
  const rows = db().prepare(`SELECT ${traceColumns} FROM ai_activities WHERE ${where}
    ORDER BY ${order} LIMIT ? OFFSET ?`)
    .all(...values, pageSize, (page - 1) * pageSize) as TraceRow[];
  const dailyCounts = db().prepare(`SELECT MIN(CAST((unixepoch(created_at) - ?) / 86400 AS INTEGER), ?) AS bucket,
    COUNT(CASE WHEN status = 'succeeded' THEN 1 END) AS succeeded,
    COUNT(CASE WHEN status = 'failed' THEN 1 END) AS failed
    FROM ai_activities WHERE ${where} AND created_at BETWEEN ? AND ?
    GROUP BY bucket`).all(Math.floor(historyStart.valueOf() / 1000), historyDays - 1, ...values, historyStart.toISOString(),
      new Date(now).toISOString()) as { bucket: number; succeeded: number; failed: number }[];
  const countsByBucket = new Map(dailyCounts.map(({ bucket, succeeded, failed }) => [bucket, { succeeded, failed }]));
  const history = Array.from({ length: historyDays }, (_, bucket) => ({
    end: new Date(historyStart.valueOf() + (bucket + 1) * dayMs).toISOString(),
    ...(countsByBucket.get(bucket) ?? { succeeded: 0, failed: 0 }),
  }));
  return { rows: rows.map(activityFromRow), summary, history, page, pages, pageSize };
}

export function isAiActivityKind(value: string | undefined): value is AiActivityKind {
  return Boolean(value && Object.hasOwn(aiActivityKinds, value));
}

const criterionRating = z.enum(Object.keys(aiCriterionRatings) as AiCriterionRating[]).optional();
export const aiReviewSchema = z.object({
  score: z.number().int().min(1).max(5),
  outcome: z.enum(["used", "not_used"]).nullable(),
  reason: z.enum(Object.keys(aiReviewReasons) as AiReviewReason[]).nullable(),
  criteria: z.object({
    accuracy: criterionRating, completeness: criterionRating, relevance: criterionRating, clarity: criterionRating,
  }).strict().optional(),
}).strict();

export const chatReplyRatingSchema = z.discriminatedUnion("vote", [
  z.object({ vote: z.literal("up") }).strict(),
  z.object({ vote: z.literal("down"), reason: z.enum(Object.keys(aiReviewReasons) as AiReviewReason[]) }).strict(),
]);

export function rateChatReply(actor: Actor, id: string, input: z.input<typeof chatReplyRatingSchema>) {
  const rating = chatReplyRatingSchema.safeParse(input);
  if (!rating.success) throw new WorkflowError("Choose valid reply feedback.", 400);
  const { vote } = rating.data;
  const score = vote === "up" ? 5 : 2;
  const reason = vote === "down" ? rating.data.reason : null;
  const result = db().prepare(`UPDATE ai_activities SET review_score = ?, review_reason = ?,
    review_criteria = COALESCE(review_criteria, '{}'), reviewed_at = ?
    WHERE id = ? AND actor_id = ? AND kind = 'chat' AND status = 'succeeded'`)
    .run(score, reason, new Date().toISOString(), id, actor.id);
  if (!result.changes) throw new WorkflowError("This AI reply is unavailable for feedback.", 404);
  return { initialScore: score, initialReason: reason };
}

export function reviewAiActivity(actor: Actor, id: string, input: z.input<typeof aiReviewSchema>) {
  const review = aiReviewSchema.safeParse(input);
  if (!review.success) throw new WorkflowError("Choose a score and valid review options.", 400);
  const { score, outcome, reason, criteria } = review.data;
  if (score <= 3 && !reason) throw new WorkflowError("Choose an improvement area for scores of 1 to 3.", 400);
  const result = db().prepare(`UPDATE ai_activities SET review_score = ?, review_outcome = ?, review_reason = ?,
    review_criteria = ?, reviewed_at = ? WHERE id = ? AND actor_id = ? AND status = 'succeeded'`)
    .run(score, outcome, reason, criteria === undefined ? null : JSON.stringify(criteria), new Date().toISOString(), id, actor.id);
  if (!result.changes) throw new WorkflowError("This AI activity is unavailable for review.", 404);
}
