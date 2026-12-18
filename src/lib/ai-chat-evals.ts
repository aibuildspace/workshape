import type { Actor } from "./accounts";
import { traceModel } from "./ai-activity";
import type { ChatChecks } from "./ai-activity-types";
import { aiEvaluationGroups, aiLearningEnabled, feedbackWindowMs, summarizeFeedback, type FeedbackSignal } from "./ai-feedback";
import { db } from "./db";

export const chatPromptVersion = "chat-v12";
export const tableChatPromptVersion = "table-chat-v3";
export const fileChatPromptVersion = "file-chat-v1";

const workspaceActionKeys = [
  "createProcessDescription", "createMap", "openAgentBuilderDomainId", "openTemplateSetupDomainId", "departmentRename",
  "showWorkQueue", "openLandscape",
] as const;

type WorkspaceActions = Partial<Record<typeof workspaceActionKeys[number], unknown>>;

export function checkChatReferences(proposal: WorkspaceActions & { processIds: string[] },
  reply: WorkspaceActions & { links: { id: string }[] }): ChatChecks {
  const requestedActions = workspaceActionKeys.filter((key) => Boolean(proposal[key]));
  const publishedLinks = new Set(reply.links.map(({ id }) => id));
  return {
    reply: "passed",
    appLinks: !proposal.processIds.length ? "skipped" : proposal.processIds.every((id) => publishedLinks.has(id)) ? "passed" : "failed",
    workspaceActions: !requestedActions.length ? "skipped" : requestedActions.every((key) => Boolean(reply[key])) ? "passed" : "failed",
  };
}

function recentChatGuidance(actor: Actor, model: string) {
  const since = new Date(Date.now() - feedbackWindowMs).toISOString();
  const signals = db().prepare(`WITH evidence AS (
    SELECT id AS traceId, review_score AS score, review_reason AS reason, COALESCE(reviewed_at, created_at) AS at, rowid,
      CASE WHEN prompt_version = ? AND (json_extract(chat_checks, '$.reply') = 'failed' OR json_extract(chat_checks, '$.appLinks') = 'failed'
        OR json_extract(chat_checks, '$.workspaceActions') = 'failed') THEN 1 ELSE 0 END AS blockedReference,
      ROW_NUMBER() OVER (PARTITION BY chat_turn_id, CASE WHEN chat_turn_id IS NULL THEN rowid END ORDER BY rowid DESC) AS attempt
    FROM ai_activities WHERE actor_id = ? AND kind = 'chat' AND model = ? AND status = 'succeeded' AND created_at >= ?
      AND COALESCE(prompt_version, '') NOT LIKE 'table-chat-%'
      AND COALESCE(prompt_version, '') NOT LIKE 'file-chat-%'
      AND COALESCE(prompt_version, '') NOT LIKE 'finance-analysis-%'
  )
  SELECT traceId, at, score, reason, blockedReference FROM evidence WHERE attempt = 1 AND (score IS NOT NULL OR blockedReference = 1)
    ORDER BY at DESC, rowid DESC LIMIT 12`).all(chatPromptVersion, actor.id, model, since) as FeedbackSignal[];
  return summarizeFeedback(signals);
}

export function chatGuidanceForRun(actor: Actor, model = traceModel()) {
  return aiLearningEnabled(actor, "chat") ? recentChatGuidance(actor, model).focus?.reason ?? null : null;
}

export function chatEvaluation(actor: Actor, model = traceModel()) {
  const { focus, evidence } = recentChatGuidance(actor, model);
  return { model, enabled: aiLearningEnabled(actor, "chat"), focus: focus && { reason: focus.reason, traces: focus.count }, evidence,
    groups: aiEvaluationGroups(actor, "chat", model, chatPromptVersion) };
}
