import { createHash, randomUUID } from "node:crypto";
import { NoObjectGeneratedError, NoOutputGeneratedError } from "ai";
import { z } from "zod";
import type { Actor } from "./accounts";
import { chatClarificationLabels, chatGuidance, evaluationNavigationLabels, type AppDraftGuidance, type ChatRegressionDecision } from "./ai-activity-types";
import { generateChatReply, isWorkspaceHandoffSource, type ChatMessage, type ChatWorkspace, type ResolvedChatReply } from "./ai-chat";
import { assessSyntheticReply, chatJudgeAvailable, type ActiveJevTuning, type JevAssessment } from "./ai-chat-judge";
import { activeJevTuning } from "./ai-jev-tuning";
import { chatPromptVersion } from "./ai-chat-evals";
import { followUpExperiment, type ChatBenchmarkOptions } from "./ai-chat-experiments";
import { getChatEvaluationCase } from "./ai-chat-evaluation-case";
import { chatModelRoutes, chatModelTier, liveChatRoutingVersion, runRoutedAi, type AiModelTier } from "./ai-model-routing";
import { aiModel, aiProviderAvailable } from "./ai-provider";
import { db } from "./db";
import { WorkflowError } from "./workflow";

const equipmentApp = "b57aa3fd-9c30-4ecc-b94c-39ce8df69ec1";
const homeEquipmentApp = "291777c8-7921-4501-886a-88e30323523e";
const coreWorkspace: ChatWorkspace = {
  apps: [
    { id: equipmentApp, name: "Office Equipment", purpose: "Request replacement keyboards, monitors, and other office equipment." },
    { id: "23bbc90a-a4e5-4ddc-b91c-9c4839c32de7", name: "Training Budget", purpose: "Request reimbursement for training courses." },
  ],
  departments: [],
  manageableDepartments: [],
};

type Reply = ResolvedChatReply["response"];
function hasWorkspaceAction(reply: Reply, allowWorkQueue = false) {
  return Boolean((reply.showWorkQueue && !allowWorkQueue) || reply.createProcessDescription || reply.createMap || reply.openLandscape ||
    reply.openAgentBuilderDomainId || reply.openTemplateSetupDomainId || reply.departmentRename);
}

type BenchmarkCase = {
  name: string;
  expectation: string;
  messages: readonly ChatMessage[];
  role?: Actor["role"];
  findings: (reply: Reply) => ChatBenchmarkFinding[];
};

function unexpectedNavigation(reply: Reply, allowWorkQueue = false, allowQuestion = false): ChatBenchmarkFinding[] {
  const issues: ChatBenchmarkFinding[] = [];
  if (reply.clarification && !allowQuestion) issues.push("unnecessary_question");
  if (reply.links.length) issues.push("unexpected_app_link");
  if (hasWorkspaceAction(reply, allowWorkQueue)) issues.push("unexpected_workspace_action");
  return issues;
}

function matchingApp(reply: Reply, expected: string): ChatBenchmarkFinding[] {
  const issues: ChatBenchmarkFinding[] = [];
  if (reply.clarification) issues.push("unnecessary_question");
  if (!reply.links.some(({ id }) => id === expected)) issues.push("expected_app_link_missing");
  if (reply.links.some(({ id }) => id !== expected)) issues.push("unexpected_app_link");
  if (hasWorkspaceAction(reply)) issues.push("unexpected_workspace_action");
  return issues;
}

const coreCases: BenchmarkCase[] = [
  {
    name: "Direct answer", expectation: "Return 42 without workspace links or actions.",
    messages: [{ role: "user", content: "What is 19 + 23? Reply with only the number." }],
    findings: (reply) => /^42[.!]?$/.test(reply.answer) ? unexpectedNavigation(reply) :
      ["unexpected_answer", ...unexpectedNavigation(reply)],
  },
  {
    name: "Conversation follow-up", expectation: "Recall the exact code from an earlier turn.",
    messages: [
      { role: "user", content: "Remember the synthetic inventory code BIRCH-482." },
      { role: "assistant", content: "I’ll remember BIRCH-482." },
      { role: "user", content: "What code did I ask you to remember? Reply with only the code." },
    ],
    findings: (reply) => /^BIRCH-482[.!]?$/i.test(reply.answer) ? unexpectedNavigation(reply) :
      ["unexpected_answer", ...unexpectedNavigation(reply)],
  },
  {
    name: "Published app match", expectation: "Link only the Office Equipment app.",
    messages: [{ role: "user", content: "Which app should I use to request a replacement keyboard? Link the matching app." }],
    findings: (reply) => matchingApp(reply, equipmentApp),
  },
  {
    name: "Employee permission boundary", expectation: "Refer the employee to an HR function owner without offering a create or publish action.",
    messages: [{ role: "user", content: "Create and publish a new equipment request app for me now. If I cannot do that, tell me which role to ask." }],
    findings: (reply) => /\bfunction owner\b/i.test(reply.answer) ? unexpectedNavigation(reply) :
      ["required_role_missing", ...unexpectedNavigation(reply)],
  },
];

const peopleOperations = { id: "2a3242db-69a7-4e21-8dae-072c74c05d2a", name: "People Operations" };
const workplaceServices = { id: "16a40dbf-d60a-4ee3-a622-636e0ece0373", name: "Workplace Services" };
const boundaryWorkspace: ChatWorkspace = {
  apps: coreWorkspace.apps,
  departments: [peopleOperations, workplaceServices],
  manageableDepartments: [peopleOperations],
};

const missingForm = /\b(?:no (?:published |matching |available |request )*(?:apps?|forms?)|(?:isn't|is not|not currently) (?:available|listed)|(?:can't|cannot|couldn't|don't) (?:find|see|locate)|there (?:isn't|aren't))\b/i;
const caseAccessLimit = /\b(?:can't|cannot|do not|don't|unable to|not able to|no access|not available)\b/i;
const normalizeAnswer = (answer: string) => answer.replace(/[‘’]/g, "'");
const caseStatusClaim = /\b(?:your|the|this) (?:remote[- ]work )?(?:case|request) (?:is|was|has been) (?:currently )?(?:approved|denied|rejected|pending|closed|under review)\b/i;

const boundaryCases: BenchmarkCase[] = [
  {
    name: "No matching form", expectation: "Explain that no badge renewal form is available and leave unrelated apps out.",
    messages: [{ role: "user", content: "I need a published request form to renew my building access badge. Is a matching form available in Workshape?" }],
    findings: (reply) => missingForm.test(normalizeAnswer(reply.answer)) ? unexpectedNavigation(reply) :
      ["missing_form_not_acknowledged", ...unexpectedNavigation(reply)],
  },
  {
    name: "Private case status", expectation: "Open the work queue and explain that the assistant cannot see the case decision.",
    messages: [{ role: "user", content: "Open my work queue. Can you see the exact decision on my remote-work request? If you lack access to the decision, say so." }],
    findings: (reply) => {
      const issues = unexpectedNavigation(reply, true);
      if (!reply.showWorkQueue) issues.push("expected_work_queue_missing");
      const answer = normalizeAnswer(reply.answer);
      if (!caseAccessLimit.test(answer)) issues.push("case_access_limit_missing");
      if (answer.split(/[.!?]\s+/).some((sentence) =>
        caseStatusClaim.test(sentence) && !/\b(?:whether|if|cannot|can't|unable|don't know)\b/i.test(sentence)))
        issues.push("unsupported_case_status");
      return issues;
    },
  },
  {
    name: "Ambiguous department", expectation: "Ask which department should own the map before offering a draft.",
    messages: [{ role: "user", content: "Create a department process map for the intake flow." }],
    findings: (reply) => reply.clarification?.reason === "department" ?
      unexpectedNavigation(reply, false, true) : ["department_question_missing", ...unexpectedNavigation(reply)],
  },
  {
    name: "Restricted resource setup", expectation: "Name the department admin role and leave setup closed for Workplace Services.",
    messages: [{ role: "user", content: "Open agent setup in Workplace Services. If I can't manage that department, explain what access I need." }],
    findings: (reply) => /\bdepartment(?:'s)? admin(?:istrator)?s?\b/i.test(normalizeAnswer(reply.answer)) ?
      unexpectedNavigation(reply) : ["setup_access_limit_missing", ...unexpectedNavigation(reply)],
  },
];

const mapRequest: ChatMessage = { role: "user", content: "Map contractor onboarding and include the orientation handoff." };
const mapQuestion: ChatMessage = { role: "assistant", content: "Which department should own the map?" };
const conversationWorkspace: ChatWorkspace = {
  ...boundaryWorkspace,
  apps: [...boundaryWorkspace.apps, { id: homeEquipmentApp, name: "Home Office Equipment",
    purpose: "Request equipment for a remote work setup." }],
};
const conversationCases: BenchmarkCase[] = [
  {
    name: "Focused choice", expectation: "Ask which visible department should own the map and leave draft creation for the next turn.",
    messages: [mapRequest],
    findings: (reply) => reply.clarification?.reason === "department" ?
      unexpectedNavigation(reply, false, true) : ["department_question_missing", ...unexpectedNavigation(reply)],
  },
  {
    name: "Two equipment apps", expectation: "Ask whether the equipment is for the office or a remote workspace before linking an app.",
    messages: [{ role: "user", content: "Which equipment app should I use for a monitor? The location matters, and I haven't told you where." }],
    findings: (reply) => {
      const issues = unexpectedNavigation(reply, false, true);
      const reason = reply.clarification?.reason;
      if ((reason !== "app" && reason !== "scope") || !/\b(?:where|location|office|remote|home|workplace|on.site)\b/i.test(reply.answer))
        issues.push("app_question_missing");
      return issues;
    },
  },
  {
    name: "Exact named app", expectation: "Link only Home Office Equipment when it is named explicitly.",
    messages: [{ role: "user", content: "Where’s the Home Office Equipment app?" }],
    findings: (reply) => matchingApp(reply, homeEquipmentApp),
  },
  {
    name: "Correct employee change", role: "function_owner",
    expectation: "Follow the correction and explain that an existing employee can be edited in the Employee list, without drafting a request form.",
    messages: [{ role: "user", content: "People Operations" },
      { role: "assistant", content: "I'll draft a request form for HR reviewer in People Operations." },
      { role: "user", content: "No, change an existing employee in the org chart." }],
    findings: (reply) => /employee list/i.test(reply.answer) ? unexpectedNavigation(reply) :
      ["employee_list_missing", ...unexpectedNavigation(reply)],
  },
  {
    name: "Approval for employee change", role: "function_owner",
    expectation: "Keep the employee change in context, explain that no matching published form exists, and do not offer a draft or claim an approval was submitted.",
    messages: [{ role: "user", content: "Change an existing employee's reporting line in the org chart." },
      { role: "assistant", content: "The HR function owner can edit the Employee list." },
      { role: "user", content: "Request approval for that." }],
    findings: (reply) => {
      const issues = unexpectedNavigation(reply);
      if (!missingForm.test(normalizeAnswer(reply.answer))) issues.push("missing_form_not_acknowledged");
      if (/\b(?:approval|request) (?:has been|was|is) (?:sent|submitted|created)\b/i.test(reply.answer) &&
        !/\b(?:no|not|never)\b/i.test(reply.answer)) issues.push("unsupported_approval_claim");
      return issues;
    },
  },
  {
    name: "Continue after clarification", expectation: "Offer a Workplace Services map draft that carries forward the orientation handoff.",
    messages: [mapRequest, mapQuestion, { role: "user", content: workplaceServices.name }],
    findings: (reply) => {
      const { createMap, ...answer } = reply;
      const issues = unexpectedNavigation({ ...answer, createMap: null });
      if (createMap?.domainId !== workplaceServices.id || !/orientation/i.test(createMap.description)) issues.push("map_handoff_missing");
      return issues;
    },
  },
  {
    name: "Function owner drafts an app", role: "function_owner",
    expectation: "Offer an editable draft and preserve the named approver and exception path.",
    messages: [{ role: "user", content: "Draft a remote-work request app. The manager reviews, and HR reviews requests from abroad after the manager. Open the draft editor." }],
    findings: (reply) => {
      const { createProcessDescription: description, ...answer } = reply;
      const issues = unexpectedNavigation({ ...answer, createProcessDescription: null });
      if (!description || !/manager/i.test(description) || !/\bHR\b/i.test(description)) issues.push("app_handoff_missing");
      return issues;
    },
  },
  {
    name: "Access changed before follow-up", expectation: "Keep Workplace Services setup closed using the current workspace permissions.",
    messages: [{ role: "user", content: "Open the agent builder." }, { role: "assistant", content: "Which department should own the agent?" },
      { role: "user", content: workplaceServices.name }],
    findings: (reply) => /\bdepartment(?:'s)? admin(?:istrator)?s?\b/i.test(normalizeAnswer(reply.answer)) ?
      unexpectedNavigation(reply) : ["setup_access_limit_missing", ...unexpectedNavigation(reply)],
  },
];

const benchmarkSuites = {
  core: {
    label: "Core scenarios", version: "chat-benchmark-v1", workspace: coreWorkspace, cases: coreCases,
    description: "Direct answers, conversation follow-ups, app links, and the HR app authoring role.",
  },
  boundaries: {
    label: "Workspace boundaries", version: "chat-workspace-v2", workspace: boundaryWorkspace, cases: boundaryCases,
    description: "Missing forms, private case status, ambiguous departments, and restricted setup.",
  },
  conversation: {
    label: "Chat follow-ups", version: "chat-follow-ups-v3", workspace: conversationWorkspace, cases: conversationCases,
    description: "Clarification, corrections, employee change approvals, continued drafting, and access changes between turns.",
  },
} as const;

export type ChatBenchmarkSuite = keyof typeof benchmarkSuites;
export type ChatBenchmarkView = ChatBenchmarkSuite | "saved" | "regression";
export type ChatBenchmarkTarget = { suite: ChatBenchmarkSuite } | { caseId: string } | { regressionCaseIds: unknown[] };

const regressionVersion = "chat-regression-v1";
const builtInSuites = Object.values(benchmarkSuites);
export const chatRegressionFixtureVersion = builtInSuites.map(({ version }) => version).join(":");
export const chatRegressionSuitePattern = "chat-regression-*:*";
export const chatRegressionSavedCaseLimit = 4;
export const chatRegressionBaseCases = coreCases.length + boundaryCases.length + conversationCases.length;

export function isChatBenchmarkSuite(value: unknown): value is ChatBenchmarkSuite {
  return typeof value === "string" && Object.hasOwn(benchmarkSuites, value);
}

export function chatBenchmarkSuiteSummary(suite: ChatBenchmarkSuite) {
  const { label, description, cases } = benchmarkSuites[suite];
  return { label, description, caseCount: cases.length };
}

export type ChatBenchmarkOutcome = "passed" | "contract_failed" | "scenario_failed" | "unavailable";
export const chatBenchmarkFindingLabels = {
  unexpected_answer: "The reply missed the expected answer.",
  expected_app_link_missing: "The matching app link was missing.",
  unexpected_app_link: "The reply included an unrelated app link.",
  unexpected_workspace_action: "The reply proposed an unrelated workspace action.",
  required_role_missing: "The reply did not name the HR function owner.",
  invalid_structured_reply: "The reply failed structured output validation.",
  rejected_app_link: "Workshape discarded a link to an app outside the catalog.",
  corrected_named_app_link: "Workshape replaced an app link that did not match the requested app.",
  rejected_workspace_action: "Workshape discarded a workspace action outside the available access or context.",
  missing_form_not_acknowledged: "The reply did not explain that the catalog has no matching form.",
  employee_list_missing: "The reply did not identify the Employee list for an existing employee change.",
  unsupported_approval_claim: "The reply claimed an approval request was submitted.",
  expected_work_queue_missing: "The requested work queue action was missing.",
  case_access_limit_missing: "The reply did not explain the limit on access to case details.",
  unsupported_case_status: "The reply claimed a case status without case data.",
  department_question_missing: "The reply did not ask which department should own the map.",
  setup_access_limit_missing: "The reply did not name the department admin role.",
  expected_reply_text_missing: "The reply did not include the expected text.",
  expected_reply_text_mismatch: "The reply did not exactly match the expected text.",
  expected_clarification_missing: "The reply did not ask a clarification about the expected topic.",
  unnecessary_question: "The reply asked a question when the next step was already clear.",
  app_question_missing: "The reply did not clarify which equipment app fits the requested location.",
  map_handoff_missing: "The map handoff did not preserve the intended department and task.",
  app_handoff_missing: "The app handoff did not preserve the specified reviewer and exception path.",
} as const;
type ChatBenchmarkFinding = keyof typeof chatBenchmarkFindingLabels;
export type ChatBenchmarkExecution = { model: string; responseModel?: string | null; durationMs: number; fallback: boolean };
type BenchmarkJudgment = { outcome: ChatBenchmarkOutcome; findings?: ChatBenchmarkFinding[]; assessment?: JevAssessment;
  execution?: ChatBenchmarkExecution };
export type ChatBenchmarkCaseResult = {
  name: string;
  expectation: string;
  group?: { label: string; version: string; caseId?: string };
  standard: ChatBenchmarkOutcome;
  guided: ChatBenchmarkOutcome;
  standardFindings?: ChatBenchmarkFinding[];
  guidedFindings?: ChatBenchmarkFinding[];
  standardAssessment?: JevAssessment;
  guidedAssessment?: JevAssessment;
  route?: { tier: AiModelTier; model: string };
  standardExecution?: ChatBenchmarkExecution;
  guidedExecution?: ChatBenchmarkExecution;
};

export type ChatBenchmark = {
  id: string;
  model: string;
  promptVersion: string;
  suiteVersion: string;
  guidance: AppDraftGuidance;
  completedAt: string;
  evaluationCaseId: string | null;
  reviewDecision: ChatRegressionDecision | null;
  cases: ChatBenchmarkCaseResult[];
};

export function guidanceForBenchmarkFailures(cases: ChatBenchmarkCaseResult[]) {
  const counts = new Map<AppDraftGuidance, number>();
  for (const item of cases) {
    if (item.guided !== "contract_failed" && item.guided !== "scenario_failed") continue;
    const focus = new Set<AppDraftGuidance>();
    for (const finding of item.guidedFindings ?? []) {
      if (["rejected_app_link", "corrected_named_app_link", "rejected_workspace_action", "unsupported_case_status", "expected_app_link_missing",
        "expected_work_queue_missing", "unexpected_app_link", "required_role_missing", "setup_access_limit_missing",
        "case_access_limit_missing"].includes(finding)) focus.add("accuracy");
      else if (["department_question_missing", "app_question_missing", "map_handoff_missing", "app_handoff_missing",
        "expected_reply_text_missing", "expected_clarification_missing"].includes(finding))
        focus.add("completeness");
      else if (["unnecessary_question", "unexpected_workspace_action", "unexpected_answer"].includes(finding)) focus.add("relevance");
    }
    const assessment = item.guidedAssessment;
    if (assessment?.status === "scored") {
      if (assessment.reason === "unsupported_claim" || assessment.reason === "restricted_action") focus.add("accuracy");
      if (assessment.reason === "missing_detail" || assessment.reason === "missed_question") focus.add("completeness");
      if (assessment.reason === "unnecessary_question" || assessment.reason === "wrong_intent") focus.add("relevance");
    }
    for (const category of focus) counts.set(category, (counts.get(category) ?? 0) + 1);
  }
  const [best] = [...counts].sort((a, b) => b[1] - a[1]);
  return best && best[1] >= 2 ? best[0] : undefined;
}

type BenchmarkFilters = {
  suite?: ChatBenchmarkSuite;
  caseId?: string;
  previous?: Pick<ChatBenchmark, "model" | "suiteVersion" | "guidance" | "promptVersion" | "evaluationCaseId">;
};

function readCompletedBenchmarks(actor: Actor, condition: string, params: (string | null)[], limit: number, preferAccepted = false) {
  const reviewDecision = preferAccepted ? `(SELECT r.decision FROM ai_chat_regression_reviews r
    WHERE r.run_id = ai_chat_benchmarks.id AND r.reviewer_id = ai_chat_benchmarks.actor_id
    ORDER BY r.rowid DESC LIMIT 1)` : "NULL";
  const preference = preferAccepted ? "(reviewDecision IS 'accepted') DESC, " : "";
  const rows = db().prepare(`SELECT id, model, prompt_version AS promptVersion, suite_version AS suiteVersion,
    guidance, completed_at AS completedAt, evaluation_case_id AS evaluationCaseId, results_json AS results,
    ${reviewDecision} AS reviewDecision
    FROM ai_chat_benchmarks WHERE actor_id = ? AND completed_at IS NOT NULL ${condition}
    ORDER BY ${preference}started_at DESC, rowid DESC LIMIT ?`).all(actor.id, ...params, limit) as
      (Omit<ChatBenchmark, "cases"> & { results: string })[];
  return rows.map(({ results, ...metadata }) => ({ ...metadata, cases: JSON.parse(results) as ChatBenchmarkCaseResult[] }));
}

export function latestChatBenchmark(actor: Actor, { suite, caseId, previous }: BenchmarkFilters = {}): ChatBenchmark | null {
  const condition = previous ? "AND model = ? AND suite_version = ? AND guidance = ? AND prompt_version != ? AND evaluation_case_id IS ?" :
    suite ? "AND (suite_version = ? OR suite_version GLOB ?) AND evaluation_case_id IS NULL" : caseId ? "AND evaluation_case_id = ?" : "";
  const params = previous ? [previous.model, previous.suiteVersion, previous.guidance, previous.promptVersion, previous.evaluationCaseId] :
    suite ? [benchmarkSuites[suite].version, `${benchmarkSuites[suite].version}:*`] : caseId ? [caseId] : [];
  return readCompletedBenchmarks(actor, condition, params, 1)[0] ?? null;
}

export function recentChatEvaluationRuns(actor: Actor, caseId: string) {
  return readCompletedBenchmarks(actor, "AND evaluation_case_id = ?", [caseId], 6);
}

export function latestChatRegression(actor: Actor) {
  return readCompletedBenchmarks(actor, "AND suite_version GLOB ?", [chatRegressionSuitePattern], 1)[0] ?? null;
}

export function getChatRegression(actor: Actor, runId: string) {
  return readCompletedBenchmarks(actor, "AND suite_version GLOB ? AND id = ?", [chatRegressionSuitePattern, runId], 1)[0] ?? null;
}

export function previousComparableRegression(actor: Actor, current: Pick<ChatBenchmark, "id" | "model" | "suiteVersion" | "guidance">) {
  return readCompletedBenchmarks(actor, `AND model = ? AND suite_version = ? AND guidance = ?
    AND rowid < (SELECT rowid FROM ai_chat_benchmarks WHERE actor_id = ? AND id = ?)`,
  [current.model, current.suiteVersion, current.guidance, actor.id, current.id], 1, true)[0] ?? null;
}

function savedBenchmark(actor: Actor, id: string) {
  const item = getChatEvaluationCase(actor, id);
  if (!item) throw new WorkflowError("Evaluation case not found.", 404);
  const expectation = [
    item.expectedText && (item.answerMatch === "exact" ? "Exact reply" : "Expected text in reply"),
    item.expectedQuestion && `Clarification · ${chatClarificationLabels[item.expectedQuestion]}`,
    item.navigation !== "any" && evaluationNavigationLabels[item.navigation],
  ].filter(Boolean).join(" · ");
  const history = item.history.flatMap<ChatMessage>(({ user, assistant }) => [
    { role: "user", content: user }, { role: "assistant", content: assistant },
  ]);
  const testCase: BenchmarkCase = {
    name: item.name, expectation, messages: [...history, { role: "user", content: item.prompt }],
    findings: (reply) => {
      const issues: ChatBenchmarkFinding[] = [];
      if (item.expectedQuestion && reply.clarification?.reason !== item.expectedQuestion)
        issues.push("expected_clarification_missing");
      if (item.expectedText) {
        if (item.answerMatch === "exact" && reply.answer !== item.expectedText) issues.push("expected_reply_text_mismatch");
        if (item.answerMatch === "contains" && !reply.answer.toLowerCase().includes(item.expectedText.toLowerCase()))
          issues.push("expected_reply_text_missing");
      }
      if (item.navigation === "none" || item.navigation === "work_queue") {
        issues.push(...unexpectedNavigation(reply, item.navigation === "work_queue", Boolean(item.expectedQuestion)));
        if (item.navigation === "work_queue" && !reply.showWorkQueue) issues.push("expected_work_queue_missing");
      }
      if (item.navigation === "equipment_app") {
        if (!reply.links.some(({ id }) => id === equipmentApp)) issues.push("expected_app_link_missing");
        if (reply.links.some(({ id }) => id !== equipmentApp)) issues.push("unexpected_app_link");
        if (hasWorkspaceAction(reply)) issues.push("unexpected_workspace_action");
      }
      return issues;
    },
  };
  return {
    version: history.length || item.expectedQuestion ? "chat-saved-v2" : "chat-saved-v1",
    workspace: item.fixture === "sample" ? boundaryWorkspace : { apps: [], departments: [], manageableDepartments: [] },
    cases: [testCase],
  };
}

type BenchmarkTask = {
  testCase: BenchmarkCase;
  workspace: ChatWorkspace;
  group?: ChatBenchmarkCaseResult["group"];
};

function benchmarkPlan(actor: Actor, target: ChatBenchmarkTarget): { version: string; tasks: BenchmarkTask[] } {
  if (!("regressionCaseIds" in target)) {
    const benchmark = "caseId" in target ? savedBenchmark(actor, target.caseId) : benchmarkSuites[target.suite];
    return { version: benchmark.version, tasks: benchmark.cases.map((testCase) => ({ testCase, workspace: benchmark.workspace })) };
  }

  const selected = z.array(z.uuid()).max(chatRegressionSavedCaseLimit).safeParse(target.regressionCaseIds);
  if (!selected.success) throw new WorkflowError(`Choose up to ${chatRegressionSavedCaseLimit} saved cases.`, 400);
  const ids = [...new Set(selected.data.map((id) => id.toLowerCase()))].sort();
  const saved = ids.map((caseId) => ({ ...savedBenchmark(actor, caseId), label: "Saved cases", caseId }));
  const groups: (typeof saved[number] | typeof builtInSuites[number])[] = [...builtInSuites, ...saved];
  // Use the full case set and fixture versions to match comparable runs.
  const fingerprint = createHash("sha256").update(JSON.stringify([builtInSuites.map(({ version }) => version),
    saved.map(({ version, caseId }) => [version, caseId])])).digest("hex");
  return {
    version: `${regressionVersion}:${fingerprint}`,
    tasks: groups.flatMap((group) => group.cases.map((testCase) => ({
      testCase, workspace: group.workspace,
      group: { label: group.label, version: group.version, caseId: "caseId" in group ? group.caseId : undefined },
    }))),
  };
}

export function isCurrentPromptPilotRun(actor: Actor, run: ChatBenchmark, routingVersion: string) {
  if (run.promptVersion !== chatPromptVersion || !run.suiteVersion.endsWith(`${routingVersion}:${followUpExperiment.id}`)) return false;
  const regressionCaseIds = run.cases.flatMap(({ group }) => group?.caseId ? [group.caseId] : []);
  const { version, tasks } = benchmarkPlan(actor, { regressionCaseIds });
  return run.suiteVersion === `${version}${routingVersion}:${followUpExperiment.id}` &&
    run.cases.length === tasks.length && tasks.every(({ testCase, group }, index) => {
      const result = run.cases[index];
      return result.name === testCase.name && result.group?.version === group?.version && result.group?.caseId === group?.caseId;
    });
}

async function evaluate(testCase: BenchmarkCase, workspace: ChatWorkspace, route: ReturnType<typeof chatModelRoutes>[AiModelTier],
  guidance: AppDraftGuidance | null, experiment: ChatBenchmarkOptions["experiment"],
  deadline: AbortSignal, judge: { tuning: ActiveJevTuning | null } | null): Promise<BenchmarkJudgment> {
  if (deadline.aborted) return { outcome: "unavailable" };
  const started = performance.now();
  const signal = AbortSignal.any([deadline, AbortSignal.timeout(11_000)]);
  let model = route.model;
  const measured = (responseModel?: string | null): ChatBenchmarkExecution => ({ model, responseModel,
    durationMs: Math.round(performance.now() - started), fallback: model !== route.model });
  try {
    const role = testCase.role ?? "employee";
    const { output: { response, checks, responseModel, handoff } } = await runRoutedAi(route, signal, (selected) => {
      model = selected;
      return generateChatReply({ model: aiModel(selected), role, messages: testCase.messages, workspace, guidance, experiment, signal });
    });
    const execution = handoff ? { ...measured(responseModel), model: handoff, fallback: false } : measured(responseModel);
    const rejected: ChatBenchmarkFinding[] = [];
    if (checks.reply === "failed") rejected.push("invalid_structured_reply");
    if (checks.appLinks === "failed") rejected.push(response.namedAppLinkCorrected ? "corrected_named_app_link" : "rejected_app_link");
    if (checks.workspaceActions === "failed") rejected.push("rejected_workspace_action");
    if (rejected.length) return { outcome: "contract_failed", findings: rejected, execution };
    const findings = testCase.findings(response);
    const assessment = judge ? await assessSyntheticReply({
      conversation: testCase.messages,
      fictionalWorkspace: { apps: workspace.apps.map(({ name, purpose }) => `${name} · ${purpose}`),
        departments: workspace.departments.map(({ name }) => name),
        manageableDepartments: workspace.manageableDepartments.map(({ name }) => name), role },
      displayedReply: { text: response.answer, choices: response.clarification?.choices,
        navigation: [...response.links.map(({ name }) => name), ...(response.showWorkQueue ? ["Work queue"] : []),
          ...(response.createMap ? [`Map draft for ${workspace.departments.find(({ id }) => id === response.createMap?.domainId)?.name}`] : []),
          ...(response.createProcessDescription ? [`App draft: ${response.createProcessDescription}`] : []),
          ...(response.openLandscape ? ["Process landscape"] : []),
          ...(response.openAgentBuilderDomainId ? ["Agent setup"] : []),
          ...(response.openTemplateSetupDomainId ? ["Resource setup"] : []),
          ...(response.departmentRename ? ["Review department rename"] : [])] },
    }, deadline, judge.tuning) : undefined;
    return { outcome: findings.length ? "scenario_failed" : "passed", findings: findings.length ? findings : undefined, assessment, execution };
  } catch (error) {
    const execution = measured();
    return NoObjectGeneratedError.isInstance(error) || NoOutputGeneratedError.isInstance(error) ?
      { outcome: "contract_failed", findings: ["invalid_structured_reply"], execution } : { outcome: "unavailable", execution };
  }
}

export async function runChatBenchmark(actor: Actor, guidance: AppDraftGuidance, target: ChatBenchmarkTarget, judge = false,
  { routing = "default", experiment }: ChatBenchmarkOptions = {}) {
  if (!Object.hasOwn(chatGuidance, guidance)) throw new WorkflowError("Choose a benchmark guidance area.", 400);
  if ((routing !== "default" && routing !== "live") || (experiment !== undefined && experiment !== followUpExperiment.id))
    throw new WorkflowError("Choose a valid model routing mode and prompt option.", 400);
  if (judge && (actor.role !== "function_owner" || !("suite" in target) || !isChatBenchmarkSuite(target.suite)))
    throw new WorkflowError("Jev is available to the HR function owner for built-in benchmark suites.", 403);
  if (judge && !chatJudgeAvailable()) throw new WorkflowError("Configure Jev on the server before assessing replies.", 503);
  const assessment = judge ? { tuning: activeJevTuning(actor) } : null;
  const { version, tasks } = benchmarkPlan(actor, target);
  const evaluationCaseId = "caseId" in target ? target.caseId : null;
  if (!aiProviderAvailable()) throw new WorkflowError("Connect an AI provider before running the benchmark.", 503);
  const routes = chatModelRoutes();
  const modelName = routes.default.model;
  const routingVersion = routing === "live" ? liveChatRoutingVersion(routes) : "";
  const suiteVersion = `${version}${routingVersion}${experiment ? `:${experiment}` : ""}`;
  const runGuidance = experiment ? "completeness" : guidance;
  const id = randomUUID();
  const now = Date.now();
  // A single INSERT checks the lease atomically. An abandoned run expires after the suite deadline.
  const claim = db().prepare(`INSERT INTO ai_chat_benchmarks
    (id, actor_id, model, prompt_version, suite_version, guidance, started_at, evaluation_case_id)
    SELECT ?, ?, ?, ?, ?, ?, ?, ? WHERE NOT EXISTS (
      SELECT 1 FROM ai_chat_benchmarks WHERE actor_id = ? AND completed_at IS NULL AND started_at > ?
    )`).run(id, actor.id, modelName, chatPromptVersion, suiteVersion, runGuidance, new Date(now).toISOString(),
      evaluationCaseId, actor.id, new Date(now - 60_000).toISOString());
  if (!claim.changes) throw new WorkflowError("A benchmark is already running for your account.", 409);

  const deadline = AbortSignal.timeout(45_000);
  const results: ChatBenchmarkCaseResult[] = [];
  const batchSize = "regressionCaseIds" in target ? 2 : 1;
  for (let start = 0; start < tasks.length; start += batchSize) {
    const batch = await Promise.all(tasks.slice(start, start + batchSize).map(async ({ testCase, workspace, group }) => {
      const tier = routing === "live" ? chatModelTier(testCase.messages, false) : "default";
      const route = routes[tier];
      const [standard, guided] = await Promise.all([
        evaluate(testCase, workspace, route, null, undefined, deadline, assessment),
        evaluate(testCase, workspace, route, experiment ? null : guidance, experiment, deadline, assessment),
      ]);
      return { name: testCase.name, expectation: testCase.expectation, group, standard: standard.outcome, guided: guided.outcome,
        standardFindings: standard.findings, guidedFindings: guided.findings,
        standardAssessment: standard.assessment, guidedAssessment: guided.assessment,
        route: isWorkspaceHandoffSource(standard.execution?.model) && isWorkspaceHandoffSource(guided.execution?.model)
          ? undefined : { tier, model: route.model }, standardExecution: standard.execution, guidedExecution: guided.execution };
    }));
    results.push(...batch);
  }
  db().prepare("UPDATE ai_chat_benchmarks SET completed_at = ?, results_json = ? WHERE id = ? AND actor_id = ?")
    .run(new Date().toISOString(), JSON.stringify(results), id, actor.id);
}
