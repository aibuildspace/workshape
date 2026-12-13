export const aiActivityKinds = {
  app_draft: "App draft", process_map: "Process map", landscape_handoff: "Landscape handoff", setup: "Resource setup",
  agent_run: "Agent run", document_details: "Document details", app_links: "App links", chat: "AI chat",
  dbt_config: "Table configuration",
} as const;
export type AiActivityKind = keyof typeof aiActivityKinds;
export const aiReviewReasons = {
  accuracy: "Accuracy", completeness: "Completeness", relevance: "Relevance", clarity: "Clarity", other: "Other",
} as const;
export type AiReviewReason = keyof typeof aiReviewReasons;
export type ChatReplyRating = { vote: "up" } | { vote: "down"; reason: AiReviewReason };

export const aiQualityRubric = {
  1: "Unusable — wrong or misleading",
  2: "Major changes needed",
  3: "Usable after substantive edits",
  4: "Usable with minor edits",
  5: "Ready to use as given",
} as const;

export const aiReviewCriteria = {
  accuracy: "Matches the request and available sources. Flags uncertainty and avoids unsupported claims.",
  completeness: "Covers the requested details, steps, or decisions.",
  relevance: "Stays focused on the task and its constraints.",
  clarity: "Is easy to understand and act on.",
} as const;
export const aiCriterionRatings = {
  major_issue: "Major issue",
  minor_issue: "Minor issue",
  met: "Meets expectations",
} as const;
export type AiCriterionRating = keyof typeof aiCriterionRatings;
export type AiReviewCriteria = Partial<Record<keyof typeof aiReviewCriteria, AiCriterionRating>>;
export type AiReviewOutcome = "used" | "not_used";
export type AiTraceStatus = "succeeded" | "failed";

export const aiSpanNames = {
  generate: "Generate result",
  provider: "OpenAI request",
  validate_output: "Validate structured output",
  read_source: "Read source document",
  load_catalog: "Load workspace catalog",
  resolve_references: "Resolve workspace references",
  prepare_draft: "Prepare editable draft",
  check_draft: "Check draft readiness",
  check_evidence: "Verify source evidence",
  save_proposal: "Save review proposal",
} as const;
export type AiSpanKind = keyof typeof aiSpanNames;
type AiSpanTiming = { offsetMs: number; durationMs: number; status: AiTraceStatus };
export type AiProviderCall = {
  responseModel: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  finishReason: string | null;
  httpStatus: number | null;
  failure: "timeout" | "cancelled" | null;
};
export type LegacyAiModelCall = AiProviderCall & AiSpanTiming;
export type AiTraceSpan = AiSpanTiming & {
  id: number;
  parentId: number;
  kind: AiSpanKind;
  provider?: AiProviderCall;
};

export const appDraftGuidance = {
  accuracy: "Check each routing condition against the description and the supplied dropdown choices. Ask about any rule that the description does not establish.",
  completeness: "Check that every explicitly requested intake field and supported review step is covered. Ask a concise question about missing details required for the form or branch.",
  relevance: "Keep only intake and review details that support this request. Leave unrelated reference material out of the form and keep questions tied to a decision the owner must make.",
  clarity: "Use short, distinct field labels and plain-language questions. Where two interpretations would change the form or routing, ask which one the owner means.",
} as const;
export type AppDraftGuidance = keyof typeof appDraftGuidance;
export const chatGuidance: Record<AppDraftGuidance, string> = {
  accuracy: "Check each suggested app and action against the supplied catalog and access. Include the exact ID in processIds when a matching app is available. Ask a brief question when the supplied information leaves the match unclear.",
  completeness: "Answer each part of the latest question. If a decision depends on missing information, say what is needed and ask a concise follow-up.",
  relevance: "Answer the latest question directly. Include workspace context and navigation only when they help complete that request.",
  clarity: "Lead with the answer and use plain language. When a user needs to act, state the immediate next step clearly.",
};
export const chatCheckNames = {
  reply: "Structured reply",
  appLinks: "Published app links",
  workspaceActions: "Allowed workspace actions",
} as const;
export const chatEvaluationFixtures = {
  empty: "Empty workspace",
  sample: "Sample workspace",
} as const;
export const chatEvaluationHistoryLimit = 3;
export const chatClarificationReasons = ["department", "managed_department", "app", "scope"] as const;
export const chatClarificationLabels: Record<typeof chatClarificationReasons[number], string> = {
  department: "Which department",
  managed_department: "Which department the caller can manage",
  app: "Which app",
  scope: "What the user wants to do",
};
export const evaluationNavigationLabels = {
  any: "Any allowed navigation",
  none: "No links or actions",
  work_queue: "Work queue only",
  equipment_app: "Office Equipment link only",
} as const;
export type ChatCheckResult = "passed" | "failed" | "skipped";
export type ChatChecks = Record<keyof typeof chatCheckNames, ChatCheckResult>;

export const chatRegressionDecisions = {
  accepted: "Results accepted",
  follow_up: "Needs follow-up",
} as const;
export type ChatRegressionDecision = keyof typeof chatRegressionDecisions;

export const appDraftChecks = {
  passed: "Form checks passed",
  questions: "Open questions",
  invalid: "Form checks need attention",
} as const;
export type AppDraftCheck = keyof typeof appDraftChecks;
