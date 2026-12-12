import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Actor } from "./accounts";
import { chatClarificationReasons, chatEvaluationFixtures, chatEvaluationHistoryLimit, evaluationNavigationLabels } from "./ai-activity-types";
import { db } from "./db";
import { WorkflowError } from "./workflow";

const evaluationCaseInput = z.object({
  traceId: z.uuid(),
  name: z.string().trim().min(1).max(100),
  prompt: z.string().trim().min(1).max(1000),
  history: z.array(z.object({ user: z.string().trim().min(1).max(1000), assistant: z.string().trim().min(1).max(1200) }))
    .max(chatEvaluationHistoryLimit).default([]),
  expectedQuestion: z.enum(chatClarificationReasons).nullable().default(null),
  fixture: z.enum(Object.keys(chatEvaluationFixtures) as (keyof typeof chatEvaluationFixtures)[]),
  answerMatch: z.enum(["contains", "exact"]),
  expectedText: z.string().trim().max(200),
  navigation: z.enum(Object.keys(evaluationNavigationLabels) as (keyof typeof evaluationNavigationLabels)[]),
  synthetic: z.literal("yes"),
});

export type ChatEvaluationCase = Omit<z.infer<typeof evaluationCaseInput>, "synthetic"> & { id: string };
export type ChatEvaluationCaseRef = Pick<ChatEvaluationCase, "id" | "name">;

export function listChatEvaluationCases(actor: Actor) {
  const rows = db().prepare(`SELECT id, name FROM ai_chat_evaluation_cases
    WHERE actor_id = ? ORDER BY created_at DESC, rowid DESC`).all(actor.id) as ChatEvaluationCaseRef[];
  return rows.map(({ id, name }) => ({ id, name }));
}

export function getChatEvaluationCase(actor: Actor, id: string) {
  const row = db().prepare(`SELECT id, trace_id AS traceId, name, prompt, history, expected_question AS expectedQuestion,
    fixture, answer_match AS answerMatch, expected_text AS expectedText, navigation
    FROM ai_chat_evaluation_cases WHERE actor_id = ? AND id = ?`)
    .get(actor.id, id) as (Omit<ChatEvaluationCase, "history"> & { history: string }) | undefined;
  if (!row) return undefined;
  return { ...row, history: JSON.parse(row.history) as ChatEvaluationCase["history"] };
}

export function chatEvaluationCaseForTrace(actor: Actor, traceId: string) {
  const row = db().prepare("SELECT id, name FROM ai_chat_evaluation_cases WHERE actor_id = ? AND trace_id = ?")
    .get(actor.id, traceId) as ChatEvaluationCaseRef | undefined;
  return row && { id: row.id, name: row.name };
}

export function createChatEvaluationCase(actor: Actor, input: unknown) {
  const parsed = evaluationCaseInput.safeParse(input);
  if (!parsed.success) {
    if (parsed.error.issues.some(({ path }) => path[0] === "history"))
      throw new WorkflowError("Enter both fictional messages in each earlier exchange, up to three exchanges.", 400);
    throw new WorkflowError("Enter a name and synthetic message, choose valid checks, and confirm the example uses fictional data.", 400);
  }
  const { traceId, name, prompt, history, expectedQuestion, fixture, answerMatch, expectedText, navigation } = parsed.data;
  if (!expectedText && navigation === "any" && !expectedQuestion)
    throw new WorkflowError("Enter expected reply text or choose a navigation check or clarification topic.", 400);
  if (expectedQuestion && navigation !== "any" && navigation !== "none")
    throw new WorkflowError("A clarification must leave links and workspace actions for a later turn.", 400);
  if (fixture === "empty" && navigation === "equipment_app")
    throw new WorkflowError("Choose the sample workspace to check for the Office Equipment link.", 400);

  db().prepare(`INSERT INTO ai_chat_evaluation_cases
    (id, actor_id, trace_id, name, prompt, history, expected_question, fixture, answer_match, expected_text, navigation, created_at)
    SELECT ?, actor_id, id, ?, ?, ?, ?, ?, ?, ?, ?, ? FROM ai_activities WHERE id = ? AND actor_id = ? AND kind = 'chat'
    ON CONFLICT(trace_id) DO NOTHING`).run(randomUUID(), name, prompt, JSON.stringify(history), expectedQuestion, fixture,
      answerMatch, expectedText, expectedQuestion ? "none" : navigation, new Date().toISOString(), traceId, actor.id);
  const saved = chatEvaluationCaseForTrace(actor, traceId);
  if (!saved) throw new WorkflowError("Chat trace not found.", 404);
  return saved;
}
