import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { chatRegressionFixtureVersion, getChatRegression, isCurrentPromptPilotRun, type ChatBenchmark } from "./ai-chat-benchmark";
import { chatPromptVersion } from "./ai-chat-evals";
import { benchmarkVersionOptions, followUpExperiment } from "./ai-chat-experiments";
import { benchmarkModelsMatch } from "./ai-chat-regression-comparison";
import { chatRegressionReviews, type RegressionReview } from "./ai-chat-regression-review";
import { chatModelRoutes, liveChatRoutingVersion } from "./ai-model-routing";
import { db, transaction } from "./db";
import { WorkflowError } from "./workflow";

const currentEventId = z.union([z.uuid(), z.literal("")]);
const changeInput = z.discriminatedUnion("intent", [
  z.object({ intent: z.literal("approve"), currentEventId, runId: z.uuid(), reviewId: z.uuid() }).strict(),
  z.object({ intent: z.literal("stop"), currentEventId }).strict(),
]);

type PilotEvent = {
  id: string; reviewId: string | null; runId: string | null; createdAt: string;
  fixtureVersion: string | null; promptVersion: string | null; suiteVersion: string | null; currentReviewId: string | null;
};

function requireOwner(actor: Actor) {
  if (actor.role !== "function_owner") throw new WorkflowError("Chat prompt pilot is unavailable.", 404);
}

function events(actorId: string, limit: number, eventId?: string) {
  return db().prepare(`SELECT e.id, e.review_id AS reviewId, b.id AS runId, e.created_at AS createdAt,
    e.fixture_version AS fixtureVersion, b.prompt_version AS promptVersion, b.suite_version AS suiteVersion,
    (SELECT id FROM ai_chat_regression_reviews WHERE run_id = b.id AND reviewer_id = e.actor_id
      ORDER BY rowid DESC LIMIT 1) AS currentReviewId
    FROM ai_chat_prompt_pilot_events e
    LEFT JOIN ai_chat_regression_reviews r ON r.id = e.review_id AND r.reviewer_id = e.actor_id AND r.decision = 'accepted'
    LEFT JOIN ai_chat_benchmarks b ON b.id = r.run_id AND b.actor_id = e.actor_id AND b.completed_at IS NOT NULL
    WHERE e.actor_id = ? AND (? IS NULL OR e.id = ?) ORDER BY e.rowid DESC LIMIT ?`)
    .all(actorId, eventId ?? null, eventId ?? null, limit) as PilotEvent[];
}

function activeEvent(event: PilotEvent | undefined, routingVersion: string) {
  return Boolean(event?.reviewId && event.runId && event.reviewId === event.currentReviewId &&
    event.fixtureVersion === chatRegressionFixtureVersion && event.promptVersion === chatPromptVersion &&
    event.suiteVersion?.endsWith(`${routingVersion}:${followUpExperiment.id}`));
}

function candidateBlocker(actor: Actor, run: ChatBenchmark, review: RegressionReview | undefined, routingVersion: string) {
  const { experiment, routing } = benchmarkVersionOptions(run.suiteVersion);
  if (!experiment || routing !== "live") return "Run the candidate with Live chat routing to qualify it for your pilot.";
  try {
    if (!isCurrentPromptPilotRun(actor, run, routingVersion))
      return "Run a new comparison with the current prompt, fixtures, and model routing.";
  } catch (error) {
    if (error instanceof WorkflowError) return "Run a new comparison with the current prompt, fixtures, and model routing.";
    throw error;
  }
  if (run.cases.some(({ standard, guided }) => standard === "unavailable" || guided === "unavailable"))
    return "Every case needs results for both prompts.";
  if (run.cases.some(({ standardExecution: standard, guidedExecution: guided }) =>
    !standard || !guided || standard.fallback || guided.fallback || !benchmarkModelsMatch(standard, guided)))
    return "Both prompts need results from the same configured model on every case.";
  if (run.cases.some(({ guided }) => guided !== "passed")) return "Every case must pass with the candidate.";
  if (run.cases.every(({ standard }) => standard === "passed")) return "The candidate needs to improve at least one case.";
  if (review?.decision !== "accepted") return "Record Results accepted on this run before approving it for your pilot.";
  return null;
}

export function activeChatPromptPilot(actor: Actor, routingVersion: string) {
  if (actor.role !== "function_owner") return null;
  const [event] = events(actor.id, 1);
  return activeEvent(event, routingVersion) ? { id: event.id, experiment: followUpExperiment.id,
    version: `${chatPromptVersion}:${followUpExperiment.id}` } : null;
}

export function chatPromptPilotEvidence(actor: Actor, eventId: string) {
  const [event] = events(actor.id, 1, eventId);
  return event?.runId ? { runId: event.runId } : null;
}

export function chatPromptPilotSettings(actor: Actor, run?: ChatBenchmark | null, review?: RegressionReview) {
  requireOwner(actor);
  const routingVersion = liveChatRoutingVersion(chatModelRoutes());
  const history = events(actor.id, 5);
  const [current] = history;
  return {
    currentId: current?.id ?? "",
    approvedRunId: current?.runId ?? null,
    active: activeEvent(current, routingVersion),
    canStop: Boolean(current?.reviewId),
    blocker: run ? candidateBlocker(actor, run, review, routingVersion) : null,
    history: history.map(({ id, runId, createdAt, promptVersion, suiteVersion }) => ({
      id, runId, createdAt, candidateVersion: suiteVersion ? `${promptVersion}:${suiteVersion.split(":").at(-1)}` : null,
    })),
  };
}

export function changeChatPromptPilot(actor: Actor, input: unknown) {
  requireOwner(actor);
  const parsed = changeInput.safeParse(input);
  if (!parsed.success) throw new WorkflowError("Choose a reviewed prompt run or return to standard chat.", 400);
  const change = parsed.data;
  transaction(() => {
    const [current] = events(actor.id, 1);
    if ((current?.id ?? "") !== change.currentEventId)
      throw new WorkflowError("Your prompt pilot changed in another tab. Reload to see its latest approval.", 409);
    let reviewId: string | null = null;
    if (change.intent === "approve") {
      const run = getChatRegression(actor, change.runId);
      if (!run) throw new WorkflowError("Completed regression run not found.", 404);
      const [review] = chatRegressionReviews(actor, run.id);
      if (review?.id !== change.reviewId) throw new WorkflowError("This review changed. Reopen the run before approving it.", 409);
      const blocker = candidateBlocker(actor, run, review, liveChatRoutingVersion(chatModelRoutes()));
      if (blocker) throw new WorkflowError(blocker, 409);
      reviewId = review.id;
    }
    if ((current?.reviewId ?? null) === reviewId) return;
    db().prepare(`INSERT INTO ai_chat_prompt_pilot_events (id, actor_id, review_id, fixture_version, created_at)
      VALUES (?, ?, ?, ?, ?)`).run(randomUUID(), actor.id, reviewId, reviewId ? chatRegressionFixtureVersion : null, new Date().toISOString());
  });
}
