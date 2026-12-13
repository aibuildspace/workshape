import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { clipTimelineSpan, spanTimeOutsideChildren, traceTimeline, traceTimingBreakdown } from "../app/ai-activity/trace-timeline";
import { traceFailureTarget } from "../app/ai-activity/trace-failure";
import type { DisplaySpan } from "../app/ai-activity/trace-hierarchy";
import { accountByEmail, createAccount } from "../src/lib/accounts";
import { getAiActivity, listAiActivities, rateChatReply, reviewAiActivity, runTracedAi, traceModel } from "../src/lib/ai-activity";
import { chatRegressionSavedCaseLimit, getChatRegression, latestChatBenchmark, latestChatRegression, previousComparableRegression,
  recentChatEvaluationRuns, runChatBenchmark, type ChatBenchmarkCaseResult } from "../src/lib/ai-chat-benchmark";
import { benchmarkModelsMatch, compareRegressionCases } from "../src/lib/ai-chat-regression-comparison";
import { chatEvaluation, chatGuidanceForRun, chatPromptVersion, checkChatReferences, tableChatPromptVersion } from "../src/lib/ai-chat-evals";
import { chatEvaluationCaseForTrace, createChatEvaluationCase, getChatEvaluationCase,
  listChatEvaluationCases } from "../src/lib/ai-chat-evaluation-case";
import { chatRegressionReviews, listChatRegressionRuns, reviewChatRegression } from "../src/lib/ai-chat-regression-review";
import { appDraftCheck, appDraftEvaluation, runEvaluatedAppDraft, setAppDraftLearning } from "../src/lib/ai-draft-evals";
import { appDraftGuidance, type AiTraceSpan, type ChatChecks } from "../src/lib/ai-activity-types";
import { setAiLearning } from "../src/lib/ai-feedback";
import { traceAiSpan } from "../src/lib/ai-model-trace";
import { db } from "../src/lib/db";
import { draftFromTemplate } from "../src/lib/process-templates";

process.env.WORKSHAPE_DB = ":memory:";

test("the waterfall ruler includes short traces and late span ends", () => {
  assert.deepEqual(traceTimeline([{ offsetMs: 0, durationMs: 0 }]), { startMs: 0, endMs: 1, ticks: [0, 1] });
  assert.deepEqual(traceTimeline([{ offsetMs: 0, durationMs: 3 }]), { startMs: 0, endMs: 3, ticks: [0, 1, 2, 3] });
  assert.deepEqual(traceTimeline([{ offsetMs: 0, durationMs: 1_821 }, { offsetMs: 1_950, durationMs: 51 }]), {
    startMs: 0, endMs: 2500, ticks: [0, 500, 1000, 1500, 2000, 2500],
  });
});

test("chat votes preserve detailed feedback and only update the caller's successful chat replies", async () => {
  const password = "Synthetic chat review password 123";
  createAccount({ email: "chat-reviewer@fixture.invalid", name: "Chat reviewer", role: "employee", password });
  createAccount({ email: "chat-other@fixture.invalid", name: "Other reviewer", role: "function_owner", password });
  const actor = accountByEmail("chat-reviewer@fixture.invalid")!;
  const other = accountByEmail("chat-other@fixture.invalid")!;
  const chat = await runTracedAi(actor, "chat", null, async () => "Synthetic reply");
  const draft = await runTracedAi(actor, "app_draft", null, async () => "Synthetic draft");
  await assert.rejects(runTracedAi(actor, "chat", null, async () => { throw new Error("Synthetic failure"); }), /Synthetic failure/);
  const failedId = listAiActivities(actor, { status: "failed" }).rows[0].id;

  assert.throws(() => rateChatReply(other, chat.traceId!, { vote: "up" }), /unavailable/);
  assert.throws(() => rateChatReply(actor, failedId, { vote: "up" }), /unavailable/);
  assert.throws(() => rateChatReply(actor, draft.traceId!, { vote: "down", reason: "clarity" }), /unavailable/);
  assert.throws(() => rateChatReply(actor, chat.traceId!, { vote: "down" } as Parameters<typeof rateChatReply>[2]), /valid reply feedback/);
  assert.deepEqual(rateChatReply(actor, chat.traceId!, { vote: "up" }), { initialScore: 5, initialReason: null });
  assert.deepEqual(getAiActivity(actor, chat.traceId!)?.reviewCriteria, {});
  assert.equal(listAiActivities(actor, { kind: "chat" }).summary.reviewed, 1);

  reviewAiActivity(actor, chat.traceId!, { score: 4, outcome: "used", reason: null, criteria: { accuracy: "met" } });
  assert.deepEqual(rateChatReply(actor, chat.traceId!, { vote: "down", reason: "clarity" }),
    { initialScore: 2, initialReason: "clarity" });
  const reviewed = getAiActivity(actor, chat.traceId!);
  assert.equal(reviewed?.reviewOutcome, "used");
  assert.deepEqual(reviewed?.reviewCriteria, { accuracy: "met" });
  rateChatReply(actor, chat.traceId!, { vote: "up" });
  assert.equal(getAiActivity(actor, chat.traceId!)?.reviewReason, null);
});

test("waterfall zoom clips spans and keeps instantaneous events on the timeline", () => {
  const operation = { offsetMs: 0, durationMs: 5000 };
  const span = { offsetMs: 1244, durationMs: 2 };
  const instant = { offsetMs: 5000, durationMs: 0 };
  const visible = traceTimeline([operation, span, instant], span);
  assert.deepEqual(visible, { startMs: 1243, endMs: 1248, ticks: [1243, 1244, 1245, 1246, 1247, 1248] });
  assert.deepEqual(clipTimelineSpan(operation, visible), { offsetMs: 1243, durationMs: 5 });
  assert.deepEqual(clipTimelineSpan({ offsetMs: 1240, durationMs: 5 }, visible), { offsetMs: 1243, durationMs: 2 });
  assert.equal(clipTimelineSpan(instant, visible), null);
  const end = traceTimeline([operation, instant], instant);
  assert.equal(end.startMs, 4995);
  assert.equal(end.endMs, 5000);
  assert.deepEqual(clipTimelineSpan(instant, end), instant);
  assert.equal(clipTimelineSpan({ offsetMs: 4980, durationMs: 15 }, end), null);
});

test("failure navigation prefers the relevant failed span and can fall back to the operation", () => {
  const span = (id: number, parentId: number, kind: DisplaySpan["kind"], offsetMs: number, durationMs: number): DisplaySpan =>
    ({ id, parentId, kind, label: kind, offsetMs, durationMs, status: "failed" });
  const operation = span(0, -1, "operation", 0, 5200);
  const generate = span(1, 0, "generate", 1, 5199);
  const retry = span(2, 1, "provider", 2, 1000);
  const provider = span(3, 1, "provider", 1200, 4000);
  const validation = span(4, 1, "validate_output", 5200, 0);
  const failures = [operation, generate, retry, provider, validation];
  assert.equal(traceFailureTarget(failures, "provider")?.id, 3);
  assert.equal(traceFailureTarget(failures, "validation")?.id, 4);
  assert.equal(traceFailureTarget(failures.slice(0, 4), "validation")?.id, 0);
  assert.equal(traceFailureTarget([{ ...operation, status: "succeeded" }, retry], null)?.id, 2);
  assert.equal(traceFailureTarget([{ ...operation, status: "succeeded" }], null), undefined);
});

test("waterfall parent bars count overlapping child intervals only once", () => {
  const parent = { offsetMs: 100, durationMs: 100 };
  assert.deepEqual(spanTimeOutsideChildren(parent, [
    { offsetMs: 50, durationMs: 60 },
    { offsetMs: 145, durationMs: 25 },
    { offsetMs: 130, durationMs: 25 },
    { offsetMs: 175, durationMs: 0 },
    { offsetMs: 190, durationMs: 80 },
    { offsetMs: 300, durationMs: 30 },
  ]), [{ offsetMs: 110, durationMs: 20 }, { offsetMs: 170, durationMs: 20 }]);
  assert.deepEqual(spanTimeOutsideChildren(parent, [{ offsetMs: 100, durationMs: 100 }]), []);
  assert.deepEqual(spanTimeOutsideChildren(parent, [{ offsetMs: 150, durationMs: 0 }]), [parent]);
});

test("trace timing counts overlapping provider calls once and stays within the recorded operation", () => {
  const span = (id: number, kind: AiTraceSpan["kind"], offsetMs: number, durationMs: number,
    status: AiTraceSpan["status"] = "succeeded"): AiTraceSpan => ({ id, kind, offsetMs, durationMs, status, parentId: 0 });
  const spans = [
    span(1, "load_catalog", 0, 50), span(2, "provider", 50, 200, "failed"), span(3, "provider", 200, 150),
    span(4, "provider", 400, 200), span(5, "provider", 650, 100),
  ];
  assert.deepEqual(traceTimingBreakdown(500, spans), { providerMs: 400, outsideProviderMs: 100 });
  assert.equal(traceTimingBreakdown(500, spans.slice(0, 1)), null);
  assert.deepEqual(traceTimingBreakdown(12, [span(1, "provider", 9, 0)]), { providerMs: 0, outsideProviderMs: 12 });
  assert.deepEqual(traceTimingBreakdown(0, [span(1, "provider", 0, 0)]), { providerMs: 0, outsideProviderMs: 0 });
});

test("AI traces keep metadata only and only their caller can score them", async () => {
  const password = "Synthetic password only 123";
  createAccount({ email: "tracer@fixture.invalid", name: "Tracer", role: "function_owner", password });
  createAccount({ email: "other@fixture.invalid", name: "Other", role: "manager", password });
  const actor = accountByEmail("tracer@fixture.invalid")!;
  const other = accountByEmail("other@fixture.invalid")!;
  const secret = "Synthetic case contents that must never be traced";
  const chatTurn = { number: 2, id: "133b5afd-43a6-438c-8294-0a5c9a0e83a9" };
  const success = await runTracedAi(actor, "chat", null, async () => {
    await Promise.all([
      traceAiSpan("generate", async () => {
        await Promise.resolve();
        return traceAiSpan("provider", () => secret);
      }),
      traceAiSpan("generate", async () => {
        await Promise.resolve();
        return traceAiSpan("validate_output", () => secret);
      }),
    ]);
    return { answer: secret };
  }, { chatTurn });
  assert.deepEqual(success.result, { answer: secret });
  assert.ok(success.traceId);
  await assert.rejects(runTracedAi(actor, "chat", null, () =>
    traceAiSpan("generate", () => traceAiSpan("validate_output", () => { throw new Error(secret); })), { chatTurn }), /Synthetic case/);
  const own = listAiActivities(actor);
  assert.equal(own.rows.length, 2);
  assert.equal(own.summary.attempts, 2);
  assert.equal(own.summary.succeeded, 1);
  assert.equal(listAiActivities(other).rows.length, 0);
  assert.equal(getAiActivity(other, success.traceId!), null);
  assert.ok(own.rows.every((row) => row.chatTurn === chatTurn.number && row.chatTurnId === chatTurn.id));
  assert.equal(JSON.stringify(db().prepare("SELECT * FROM ai_activities").all()).includes(secret), false);
  assert.throws(() => reviewAiActivity(other, success.traceId!, { score: 5, outcome: "used", reason: null }), /unavailable/);
  assert.throws(() => reviewAiActivity(actor, success.traceId!, { score: 6, outcome: "used", reason: null }), /Choose a score/);
  assert.throws(() => reviewAiActivity(actor, success.traceId!, { score: 2, outcome: "not_used", reason: null }), /improvement area/);
  const failedId = own.rows.find((row) => row.status === "failed")!.id;
  assert.throws(() => reviewAiActivity(actor, failedId, { score: 1, outcome: "not_used", reason: "accuracy" }), /unavailable/);
  db().prepare("UPDATE ai_activities SET duration_ms = ? WHERE id = ?").run(100, success.traceId);
  db().prepare("UPDATE ai_activities SET duration_ms = ? WHERE id = ?").run(600, failedId);
  const pending = listAiActivities(actor, { days: 7, reviewed: "pending" });
  assert.deepEqual(pending.rows.map((row) => row.id), [success.traceId]);
  assert.equal(pending.summary.p95, 100);
  assert.equal(listAiActivities(actor).summary.p50, 350);
  assert.equal(listAiActivities(actor).summary.p95, 600);
  assert.equal(listAiActivities(actor, { status: "failed" }).summary.succeeded, 0);
  assert.equal(listAiActivities(actor, { sort: "slowest" }).rows[0].id, failedId);
  const failureHistory = listAiActivities(actor, { days: 7, status: "failed" }).history;
  assert.equal(failureHistory.length, 7);
  assert.equal(failureHistory.at(-1)?.failed, 1);
  assert.equal(failureHistory.reduce((total, day) => total + day.succeeded, 0), 0);
  assert.ok(listAiActivities(other).history.every((day) => day.succeeded === 0 && day.failed === 0));
  reviewAiActivity(actor, success.traceId!, { score: 4, outcome: "used", reason: "clarity" });
  const original = listAiActivities(actor);
  assert.equal(original.summary.olderReviews, 1);
  assert.equal(original.summary.score, null);
  assert.equal(original.summary.used, 1);
  reviewAiActivity(actor, success.traceId!, { score: 4, outcome: null, reason: "clarity", criteria: { clarity: "minor_issue" } });
  const reviewed = listAiActivities(actor, { id: success.traceId!, reviewed: "reviewed" });
  assert.equal(reviewed.summary.score, 4);
  assert.equal(reviewed.summary.outcomes, 0);
  assert.equal(reviewed.summary.olderReviews, 0);
  assert.deepEqual(getAiActivity(actor, success.traceId!)?.reviewCriteria, { clarity: "minor_issue" });
  assert.ok(getAiActivity(actor, success.traceId!)?.startedAt);
  const completed = getAiActivity(actor, success.traceId!)!.spans;
  assert.deepEqual(completed.map(({ kind, parentId, status }) => [kind, parentId, status]), [
    ["generate", 0, "succeeded"], ["generate", 0, "succeeded"],
    ["provider", 1, "succeeded"], ["validate_output", 2, "succeeded"],
  ]);
  for (const child of completed.filter(({ parentId }) => parentId !== 0)) {
    const parent = completed.find(({ id }) => id === child.parentId)!;
    assert.ok(parent.offsetMs <= child.offsetMs);
    assert.ok(parent.offsetMs + parent.durationMs >= child.offsetMs + child.durationMs);
  }
  assert.deepEqual(getAiActivity(actor, failedId)?.spans.map(({ status }) => status), ["failed", "failed"]);
  const previousCall = {
    offsetMs: 2, durationMs: 80, status: "failed", responseModel: null, inputTokens: null,
    outputTokens: null, finishReason: null, httpStatus: 429, failure: null,
  };
  db().prepare("UPDATE ai_activities SET trace_spans = NULL, model_calls = ? WHERE id = ?")
    .run(JSON.stringify([previousCall]), failedId);
  const legacy = getAiActivity(actor, failedId)?.spans[0];
  assert.equal(legacy?.kind, "provider");
  assert.equal(legacy.parentId, 0);
  assert.equal(legacy.provider?.httpStatus, 429);
});

test("review feedback guides only opted-in app drafts for the caller and current model", async (context) => {
  const originalModel = process.env.OPENAI_MODEL;
  context.after(() => {
    if (originalModel === undefined) delete process.env.OPENAI_MODEL;
    else process.env.OPENAI_MODEL = originalModel;
  });
  process.env.OPENAI_MODEL = "synthetic-draft-model";
  const password = "Synthetic password only 123";
  createAccount({ email: "draft-learner@fixture.invalid", name: "Learner", role: "function_owner", password });
  createAccount({ email: "draft-outsider@fixture.invalid", name: "Outsider", role: "function_owner", password });
  const actor = accountByEmail("draft-learner@fixture.invalid")!;
  const other = accountByEmail("draft-outsider@fixture.invalid")!;
  const secret = "Synthetic draft details to keep out of evaluation storage.";
  const processDraft = { ...draftFromTemplate("flexible-work")!, purpose: secret };
  const draft = { process: processDraft, questions: [] };
  assert.equal(appDraftCheck(draft), "passed");
  assert.equal(appDraftCheck({ ...draft, questions: ["Confirm who should review exceptions."] }), "questions");
  assert.equal(appDraftCheck({ ...draft, process: { ...processDraft, fields: [] } }), "invalid");

  const standard = (guidance: string | undefined) => {
    assert.equal(guidance, undefined);
    return Promise.resolve(draft);
  };
  const first = await runEvaluatedAppDraft(actor, null, standard);
  reviewAiActivity(actor, first.traceId!, { score: 2, outcome: "not_used", reason: "completeness" });
  setAppDraftLearning(actor, true);
  const second = await runEvaluatedAppDraft(actor, null, standard);
  reviewAiActivity(actor, second.traceId!, { score: 3, outcome: "not_used", reason: "completeness", criteria: {} });
  assert.deepEqual(appDraftEvaluation(actor).focus, { reason: "completeness", reviews: 2 });
  assert.deepEqual(appDraftEvaluation(actor).evidence.map(({ traceId, review, blockedReference }) => ({ traceId, review, blockedReference })), [
    { traceId: second.traceId, review: { score: 3, reason: "completeness" }, blockedReference: false },
    { traceId: first.traceId, review: { score: 2, reason: "completeness" }, blockedReference: false },
  ]);

  setAppDraftLearning(other, true);
  assert.equal(appDraftEvaluation(other).focus, null);
  assert.deepEqual(appDraftEvaluation(other).evidence, []);
  assert.equal((await runEvaluatedAppDraft(other, null, standard)).guidance, null);
  await assert.rejects(runEvaluatedAppDraft(actor, null, async (guidance) => {
    assert.equal(guidance, appDraftGuidance.completeness);
    throw new Error("Synthetic provider outage");
  }), /Synthetic provider outage/);
  const guided = await runEvaluatedAppDraft(actor, null, async (guidance) => {
    assert.equal(guidance, appDraftGuidance.completeness);
    return draft;
  });
  reviewAiActivity(actor, guided.traceId!, { score: 5, outcome: "used", reason: null, criteria: {} });
  const groups = appDraftEvaluation(actor).groups;
  assert.deepEqual(groups.map(({ guidance, attempts, checked, averageScore, earlierReviews, used }) =>
    ({ guidance, attempts, checked, averageScore, earlierReviews, used })), [
    { guidance: null, attempts: 2, checked: 2, averageScore: 3, earlierReviews: 1, used: 0 },
    { guidance: "completeness", attempts: 2, checked: 1, averageScore: 5, earlierReviews: 0, used: 1 },
  ]);
  const guidedTrace = getAiActivity(actor, guided.traceId!);
  assert.equal(guidedTrace?.draftCheck, "passed");
  assert.equal(guidedTrace.spans[0].kind, "check_draft");
  assert.equal(JSON.stringify(db().prepare("SELECT * FROM ai_activities").all()).includes(secret), false);

  process.env.OPENAI_MODEL = "different-synthetic-model";
  assert.equal(appDraftEvaluation(actor).focus, null);
  assert.equal((await runEvaluatedAppDraft(actor, null, standard)).guidance, null);
  process.env.OPENAI_MODEL = "synthetic-draft-model";
  db().prepare("UPDATE ai_activities SET created_at = '2000-01-01T00:00:00Z' WHERE id = ?").run(first.traceId);
  assert.equal(appDraftEvaluation(actor).focus, null);
  assert.deepEqual(appDraftEvaluation(actor).evidence.map(({ traceId }) => traceId), [second.traceId]);
  db().prepare("UPDATE ai_activities SET created_at = ? WHERE id = ?").run(new Date().toISOString(), first.traceId);
  setAppDraftLearning(actor, false);
  assert.equal(appDraftEvaluation(actor).enabled, false);
  assert.equal((await runEvaluatedAppDraft(actor, null, standard)).guidance, null);
  const configuration = await runTracedAi(actor, "dbt_config", null, async () => ({}));
  assert.ok(configuration.traceId);
});

test("chat checks and reviews guide later calls only for the opted-in caller and model", async () => {
  const password = "Synthetic password only 123";
  createAccount({ email: "chat-learner@fixture.invalid", name: "Chat learner", role: "employee", password });
  createAccount({ email: "chat-outsider@fixture.invalid", name: "Chat outsider", role: "employee", password });
  const learner = accountByEmail("chat-learner@fixture.invalid")!;
  const outsider = accountByEmail("chat-outsider@fixture.invalid")!;
  const actions = { createProcessDescription: null, createMap: null, openAgentBuilderDomainId: null, openTemplateSetupDomainId: null };
  const reply = { ...actions, links: [{ id: "published" }] };
  const blocked = checkChatReferences({ ...actions, processIds: ["published", "missing"], createMap: { domainId: "missing" } }, reply);
  assert.deepEqual(blocked, { reply: "passed", appLinks: "failed", workspaceActions: "failed" });
  const passed = checkChatReferences({ ...actions, processIds: ["published"] }, reply);
  assert.deepEqual(passed, { reply: "passed", appLinks: "passed", workspaceActions: "skipped" });
  const departmentRename = { domainId: "department", name: "People Operations" };
  const renameRequest = { ...actions, processIds: [], departmentRename };
  const renameReply = { ...actions, links: [], departmentRename };
  assert.equal(checkChatReferences(renameRequest, { ...renameReply, departmentRename: null }).workspaceActions, "failed");
  assert.equal(checkChatReferences(renameRequest, renameReply).workspaceActions, "passed");

  function record(actor: typeof learner, checks: ChatChecks) {
    return runTracedAi(actor, "chat", null, async () => checks, {
      evaluation: { promptVersion: chatPromptVersion, guidance: chatGuidanceForRun(actor), check: (result) => result },
    });
  }

  const first = await record(learner, blocked);
  assert.ok(first.traceId);
  assert.deepEqual(getAiActivity(learner, first.traceId)?.chatChecks, blocked);
  reviewAiActivity(learner, first.traceId, { score: 2, reason: "accuracy", outcome: null, criteria: {} });
  await record(outsider, blocked);
  assert.equal(chatEvaluation(learner).focus, null);
  assert.deepEqual(chatEvaluation(learner).evidence.map(({ traceId, review, blockedReference }) => ({ traceId, review, blockedReference })), [
    { traceId: first.traceId, review: { score: 2, reason: "accuracy" }, blockedReference: true },
  ]);
  for (const promptVersion of ["table-chat-v1", tableChatPromptVersion]) {
    const tableTrace = await runTracedAi(learner, "chat", null, async () => passed,
      { evaluation: { promptVersion, check: (result) => result } });
    reviewAiActivity(learner, tableTrace.traceId!, { score: 2, reason: "accuracy", outcome: null, criteria: {} });
  }
  assert.deepEqual(chatEvaluation(learner).evidence.map(({ traceId }) => traceId), [first.traceId]);
  setAiLearning(learner, "app_draft", true);

  const second = await record(learner, passed);
  assert.ok(second.traceId);
  reviewAiActivity(learner, second.traceId, { score: 3, reason: "accuracy", outcome: "used", criteria: {} });
  assert.deepEqual(chatEvaluation(learner).focus, { reason: "accuracy", traces: 2 });
  assert.deepEqual(chatEvaluation(learner).evidence.map(({ traceId }) => traceId), [second.traceId, first.traceId]);
  assert.equal(chatGuidanceForRun(learner), null);
  setAiLearning(learner, "chat", true);
  setAiLearning(outsider, "chat", true);
  assert.equal(chatGuidanceForRun(learner), "accuracy");
  assert.equal(chatGuidanceForRun(outsider), null);
  assert(chatEvaluation(outsider).evidence.every(({ traceId }) => traceId !== first.traceId && traceId !== second.traceId));
  assert.equal(getAiActivity(outsider, second.traceId), null);

  const guided = await record(learner, passed);
  assert.ok(guided.traceId);
  assert.equal(getAiActivity(learner, guided.traceId)?.guidance, "accuracy");
  assert.deepEqual(chatEvaluation(learner).groups.map(({ guidance, checked, passed: passCount, reviewed }) =>
    ({ guidance, checked, passCount, reviewed })), [
    { guidance: null, checked: 2, passCount: 1, reviewed: 2 },
    { guidance: "accuracy", checked: 1, passCount: 1, reviewed: 0 },
  ]);
  db().prepare("UPDATE ai_activities SET model = ? WHERE id = ?").run(`${traceModel()}-previous`, first.traceId);
  assert.equal(chatGuidanceForRun(learner), null);
  assert.deepEqual(chatEvaluation(learner).evidence.map(({ traceId }) => traceId), [second.traceId]);
  setAiLearning(learner, "chat", false);
  assert.equal(chatEvaluation(learner).enabled, false);
});

test("feedback learning counts repeated attempts at the same chat turn only once", async () => {
  createAccount({ email: "repeated-turn@fixture.invalid", name: "Chat fixture", role: "employee", password: "Synthetic password only 123" });
  const actor = accountByEmail("repeated-turn@fixture.invalid")!;
  const blocked: ChatChecks = { reply: "passed", appLinks: "failed", workspaceActions: "skipped" };
  const turn = { number: 1, id: "feadaa88-d1e2-4fcb-aaf8-3430bf77b07e" };
  const evaluation = { promptVersion: chatPromptVersion, guidance: null, check: (checks: ChatChecks) => checks };
  setAiLearning(actor, "chat", true);
  await runTracedAi(actor, "chat", null, async () => blocked, { chatTurn: turn, evaluation });
  const retry = await runTracedAi(actor, "chat", null, async () => blocked, { chatTurn: turn, evaluation });
  assert.equal(chatGuidanceForRun(actor), null);
  assert.deepEqual(chatEvaluation(actor).evidence.map(({ traceId }) => traceId), [retry.traceId]);
  await runTracedAi(actor, "chat", null, async () => blocked, { chatTurn: { number: 2, id: "f89d3403-2d61-41a2-ac52-f6fc414284ec" }, evaluation });
  assert.equal(chatGuidanceForRun(actor), "accuracy");
});

test("benchmark history compares earlier prompts for the same caller, model, guidance, and suite", () => {
  const password = "Synthetic password only 123";
  createAccount({ email: "benchmark@fixture.invalid", name: "Benchmark", role: "employee", password });
  createAccount({ email: "benchmark-other@fixture.invalid", name: "Other benchmark", role: "employee", password });
  const caller = accountByEmail("benchmark@fixture.invalid")!;
  const outsider = accountByEmail("benchmark-other@fixture.invalid")!;
  const insert = db().prepare(`INSERT INTO ai_chat_benchmarks
    (id, actor_id, model, prompt_version, suite_version, guidance, started_at, completed_at, results_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]')`);
  for (const [index, entry] of [
    [caller.id, "fixture-model", "chat-v1", "chat-benchmark-v1", "accuracy"],
    [caller.id, "different-model", "chat-v0", "chat-benchmark-v1", "accuracy"],
    [caller.id, "fixture-model", "chat-v0", "different-suite", "accuracy"],
    [caller.id, "fixture-model", "chat-v0", "chat-benchmark-v1", "clarity"],
    [outsider.id, "fixture-model", "chat-v0", "chat-benchmark-v1", "accuracy"],
    [caller.id, "fixture-model", "chat-v2", "chat-benchmark-v1", "accuracy"],
    [caller.id, "fixture-model", "chat-v3", "chat-workspace-v1", "accuracy"],
    [caller.id, "fixture-model", "chat-v4", "chat-workspace-v2", "accuracy"],
  ].entries()) {
    const time = new Date(index * 1000).toISOString();
    insert.run(`fixture-benchmark-${index}`, ...entry, time, time);
  }
  const latest = latestChatBenchmark(caller, { suite: "core" });
  assert.equal(latest?.promptVersion, "chat-v2");
  assert.equal(latestChatBenchmark(caller, { previous: latest! })?.promptVersion, "chat-v1");
  const boundaries = latestChatBenchmark(caller, { suite: "boundaries" });
  assert.equal(boundaries?.promptVersion, "chat-v4");
  assert.equal(latestChatBenchmark(caller, { previous: boundaries! }), null);
  assert.equal(latestChatBenchmark(outsider, { suite: "core" })?.promptVersion, "chat-v0");
  assert.equal(latestChatBenchmark(outsider, { suite: "boundaries" }), null);
});

test("saved evaluation cases use explicit synthetic input and stay private to the trace caller", async () => {
  const password = "Synthetic password only 123";
  createAccount({ email: "evaluation-author@fixture.invalid", name: "Case author", role: "employee", password });
  createAccount({ email: "evaluation-outsider@fixture.invalid", name: "Case outsider", role: "function_owner", password });
  const author = accountByEmail("evaluation-author@fixture.invalid")!;
  const outsider = accountByEmail("evaluation-outsider@fixture.invalid")!;
  const trace = await runTracedAi(author, "chat", null, async () => "Original answer excluded from the saved case");
  const nextTrace = await runTracedAi(author, "chat", null, async () => "Another chat answer");
  const draft = await runTracedAi(author, "app_draft", null, async () => "A synthetic draft");
  const input = { traceId: trace.traceId!, name: "Arithmetic", prompt: "What is 20 + 1?",
    fixture: "empty", answerMatch: "exact", expectedText: "21", navigation: "none", synthetic: "yes" };

  assert.throws(() => createChatEvaluationCase(outsider, input), /Chat trace not found/);
  assert.throws(() => createChatEvaluationCase(author, { ...input, traceId: draft.traceId }), /Chat trace not found/);
  assert.throws(() => createChatEvaluationCase(author, { ...input, synthetic: "" }), /fictional data/);
  assert.throws(() => createChatEvaluationCase(author, { ...input, expectedText: " ", navigation: "any" }), /choose a navigation check/);
  assert.throws(() => createChatEvaluationCase(author, { ...input, navigation: "equipment_app" }), /sample workspace/);
  const saved = createChatEvaluationCase(author, input);
  const second = createChatEvaluationCase(author, { ...input, traceId: nextTrace.traceId, name: "Second case" });
  assert.deepEqual(createChatEvaluationCase(author, { ...input, name: "Duplicate attempt" }), saved);
  assert.deepEqual(chatEvaluationCaseForTrace(author, trace.traceId!), saved);
  assert.equal(getChatEvaluationCase(author, saved.id)?.prompt, input.prompt);
  assert.deepEqual(getChatEvaluationCase(author, saved.id)?.history, []);
  assert.equal(getChatEvaluationCase(author, saved.id)?.expectedQuestion, null);
  assert.equal(chatEvaluationCaseForTrace(outsider, trace.traceId!), undefined);
  assert.equal(getChatEvaluationCase(outsider, saved.id), undefined);
  assert.deepEqual(listChatEvaluationCases(outsider), []);
  await assert.rejects(runChatBenchmark(outsider, "accuracy", { caseId: saved.id }), /Evaluation case not found/);
  await assert.rejects(runChatBenchmark(outsider, "accuracy", { regressionCaseIds: [saved.id] }), /Evaluation case not found/);
  await assert.rejects(runChatBenchmark(author, "accuracy", {
    regressionCaseIds: Array.from({ length: chatRegressionSavedCaseLimit + 1 }, () => saved.id),
  }), /Choose up to/);
  assert.equal(db().prepare("SELECT COUNT(*) AS count FROM ai_chat_benchmarks WHERE actor_id = ? OR actor_id = ?")
    .get(author.id, outsider.id)?.count, 0);

  const insert = db().prepare(`INSERT INTO ai_chat_benchmarks
    (id, actor_id, model, prompt_version, suite_version, guidance, started_at, completed_at, results_json, evaluation_case_id)
    VALUES (?, ?, 'sample-model', 'chat-v4', 'chat-saved-v1', 'accuracy', ?, ?, '[]', ?)`);
  for (const [index, caseId] of [saved.id, saved.id, second.id].entries()) {
    const time = new Date(index * 1000).toISOString();
    insert.run(`saved-eval-run-${index}`, author.id, time, time, caseId);
  }
  assert.deepEqual(recentChatEvaluationRuns(author, saved.id).map(({ id }) => id), ["saved-eval-run-1", "saved-eval-run-0"]);
  assert.deepEqual(recentChatEvaluationRuns(outsider, saved.id), []);
  assert.equal(latestChatBenchmark(author, { suite: "core" }), null);
});

test("a saved conversation replays both arms and checks the expected clarification topic", async (t) => {
  const email = "evaluation-conversation@fixture.invalid";
  createAccount({ email, name: "Conversation author", role: "employee", password: "Synthetic password only 123" });
  const actor = accountByEmail(email)!;
  const trace = await runTracedAi(actor, "chat", null, async () => "Actual reply excluded from benchmark input");
  const history = [
    { user: "Build a process map for contractor orientation.", assistant: "Which steps should it include?" },
    { user: "The badge handoff.", assistant: "I can include the badge handoff." },
  ];
  const input = { traceId: trace.traceId!, name: "Map ownership after scope", prompt: "Which choice is still open?",
    history, expectedQuestion: "department", fixture: "sample", answerMatch: "contains", expectedText: "", navigation: "any", synthetic: "yes" };
  assert.throws(() => createChatEvaluationCase(actor, { ...input, navigation: "work_queue" }), /clarification must leave links/);
  assert.throws(() => createChatEvaluationCase(actor, { ...input, history: [{ user: "Incomplete", assistant: " " }] }), /both fictional messages/);
  assert.throws(() => createChatEvaluationCase(actor, { ...input, history: [...history, ...history] }), /up to three/);
  const saved = createChatEvaluationCase(actor, input);
  assert.deepEqual(getChatEvaluationCase(actor, saved.id)?.history, history);
  assert.equal(getChatEvaluationCase(actor, saved.id)?.navigation, "none");

  const environment = { OPENAI_API_KEY: "synthetic-conversation-key", OPENAI_MODEL: "benchmark-default-fixture",
    OPENAI_REASONING_MODEL: "benchmark-reasoning-fixture" };
  for (const [key, value] of Object.entries(environment)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const seen: unknown[] = [];
  const routedRequests: { model: string; candidate: boolean }[] = [];
  const provider = t.mock.method(globalThis, "fetch", async (_url: unknown, request?: RequestInit) => {
    const raw = String(request?.body);
    const body = JSON.parse(raw);
    const candidate = raw.includes("use the user's latest explicit answer");
    routedRequests.push({ model: body.model, candidate });
    for (const message of body.input) {
      if (!Array.isArray(message.content)) continue;
      for (const { text } of message.content) {
        if (typeof text === "string" && text.startsWith('{"catalog"')) seen.push(JSON.parse(text).conversation);
      }
    }
    if (candidate && body.model === environment.OPENAI_REASONING_MODEL)
      return Response.json({ error: { message: "Fixture model unavailable", code: "model_not_found" } }, { status: 404 });
    const guided = candidate || raw.includes("If a decision depends on missing information");
    const output = { answer: guided ? "Which department should own the map?" : "What else should the map include?",
      processIds: [], showWorkQueue: false, createProcessDescription: null, createMap: null, openLandscape: false,
      openAgentBuilderDomainId: null, openTemplateSetupDomainId: null, departmentRename: null, replyKind: "clarification",
      clarification: { reason: guided ? "department" : "scope", choices: [] } };
    return Response.json({ id: "response_fixture", created_at: 1, model: body.model, status: "completed",
      output: [{ id: "message_fixture", type: "message", role: "assistant", status: "completed",
        content: [{ type: "output_text", text: JSON.stringify({ conversationContext: null, ...output }), annotations: [] }] }],
      usage: { input_tokens: 30, output_tokens: 20, total_tokens: 50 } });
  });
  await runChatBenchmark(actor, "completeness", { caseId: saved.id });
  const expected = history.flatMap(({ user, assistant }) => [
    { role: "user", content: user }, { role: "assistant", content: assistant },
  ]).concat({ role: "user", content: input.prompt });
  assert.equal(provider.mock.callCount(), 2);
  assert.deepEqual(seen, [expected, expected]);
  const [run] = recentChatEvaluationRuns(actor, saved.id);
  assert.equal(run.suiteVersion, "chat-saved-v2");
  assert.equal(run.cases[0].standard, "scenario_failed");
  assert.deepEqual(run.cases[0].standardFindings, ["expected_clarification_missing"]);
  assert.equal(run.cases[0].guided, "passed");
  assert(!JSON.stringify(run).includes(history[0].user));

  await runChatBenchmark(actor, "completeness", { caseId: saved.id }, false, { routing: "live", experiment: "follow-up-v1" });
  assert.deepEqual(routedRequests.slice(2), [
    { model: environment.OPENAI_REASONING_MODEL, candidate: false },
    { model: environment.OPENAI_REASONING_MODEL, candidate: true },
    { model: environment.OPENAI_MODEL, candidate: true },
  ]);
  const [routed] = recentChatEvaluationRuns(actor, saved.id);
  assert.match(routed.suiteVersion, /^chat-saved-v2:live:[a-f0-9]+:follow-up-v1$/);
  const [result] = routed.cases;
  assert.deepEqual(result.route, { tier: "reasoning", model: environment.OPENAI_REASONING_MODEL });
  assert.equal(result.standardExecution?.fallback, false);
  assert.equal(result.guidedExecution?.fallback, true);
  assert(result.guidedExecution && result.guidedExecution.durationMs >= 0);
  assert.equal(benchmarkModelsMatch(result.standardExecution, result.guidedExecution), false);
  const earlierModel = { ...run.cases[0], guidedExecution: result.standardExecution };
  assert.equal(compareRegressionCases(routed.cases, [earlierModel])[0].change, "unavailable");
});

test("regression history matches the caller, model, guidance and case set", () => {
  const password = "Synthetic password only 123";
  createAccount({ email: "regression@fixture.invalid", name: "Regression reviewer", role: "employee", password });
  createAccount({ email: "regression-other@fixture.invalid", name: "Other reviewer", role: "function_owner", password });
  const caller = accountByEmail("regression@fixture.invalid")!;
  const outsider = accountByEmail("regression-other@fixture.invalid")!;
  const insert = db().prepare(`INSERT INTO ai_chat_benchmarks
    (id, actor_id, model, prompt_version, suite_version, guidance, started_at, completed_at, results_json)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, '[]')`);
  const fixtures = [
    ["earlier", caller.id, "fixture-model", "chat-v3", "chat-regression-v1:dataset-a", "accuracy", true],
    ["other-account", outsider.id, "fixture-model", "chat-v4", "chat-regression-v1:dataset-a", "accuracy", true],
    ["other-model", caller.id, "different-model", "chat-v4", "chat-regression-v1:dataset-a", "accuracy", true],
    ["other-case-set", caller.id, "fixture-model", "chat-v4", "chat-regression-v1:dataset-b", "accuracy", true],
    ["other-guidance", caller.id, "fixture-model", "chat-v4", "chat-regression-v1:dataset-a", "clarity", true],
    ["excluded-unfinished", caller.id, "fixture-model", "chat-v4", "chat-regression-v1:dataset-a", "accuracy", false],
    ["current", caller.id, "fixture-model", "chat-v4", "chat-regression-v1:dataset-a", "accuracy", true],
    ["later-core", caller.id, "fixture-model", "chat-v4", "chat-benchmark-v1", "accuracy", true],
  ] as const;
  for (const [index, [id, actorId, model, prompt, version, guidance, completed]] of fixtures.entries()) {
    const time = new Date(index * 1000).toISOString();
    insert.run(`regression-${id}`, actorId, model, prompt, version, guidance, time, completed ? time : null);
  }
  const latest = latestChatRegression(caller)!;
  assert.equal(latest.id, "regression-current");
  assert.equal(previousComparableRegression(caller, latest)?.id, "regression-earlier");
  assert.equal(previousComparableRegression(outsider, latest), null);
  assert.equal(latestChatRegression(outsider)?.id, "regression-other-account");
  assert.equal(latestChatBenchmark(caller, { suite: "core" })?.id, "regression-later-core");
});

test("regression reviews are revision-checked and scoped to the caller and completed run", () => {
  const password = "Synthetic password only 123";
  createAccount({ email: "regression-author@fixture.invalid", name: "Run author", role: "employee", password });
  createAccount({ email: "regression-admin@fixture.invalid", name: "Other admin", role: "function_owner", password });
  const author = accountByEmail("regression-author@fixture.invalid")!;
  const outsider = accountByEmail("regression-admin@fixture.invalid")!;
  const builtIn = randomUUID();
  const unfinished = randomUUID();
  const runIds = Array.from({ length: 10 }, () => randomUUID());
  const runId = runIds[0];
  const insert = db().prepare(`INSERT INTO ai_chat_benchmarks
    (id, actor_id, model, prompt_version, suite_version, guidance, started_at, completed_at, results_json)
    VALUES (?, ?, 'sample-model', 'chat-v4', ?, 'accuracy', ?, ?, '[]')`);
  for (const [index, id] of [...runIds, builtIn, unfinished].entries()) {
    const at = new Date(1_000 * index).toISOString();
    insert.run(id, author.id, id === builtIn ? "chat-benchmark-v1" : "chat-regression-v1:fixture",
      at, id === unfinished ? null : at);
  }
  const draft = { runId, decision: "accepted", previousReviewId: "" };
  assert.equal(listChatRegressionRuns(author).total, 10);
  assert.equal(listChatRegressionRuns(author).rows.length, 8);
  assert.equal(listChatRegressionRuns(author, 200).page, 2);
  assert.equal(getChatRegression(author, runId)?.id, runId);
  assert.equal(getChatRegression(outsider, runId), null);
  assert.deepEqual(listChatRegressionRuns(outsider).rows, []);
  assert.throws(() => reviewChatRegression(outsider, draft), /Completed regression run not found/);
  assert.throws(() => reviewChatRegression(author, { ...draft, runId: unfinished }), /Completed regression run not found/);
  assert.throws(() => reviewChatRegression(author, { ...draft, runId: builtIn }), /Completed regression run not found/);
  assert.throws(() => reviewChatRegression(author, { ...draft, decision: "publish" }), /Choose a review decision/);
  reviewChatRegression(author, draft);
  reviewChatRegression(author, draft);
  const accepted = chatRegressionReviews(author, runId);
  assert.equal(accepted.length, 1);
  assert.throws(() => reviewChatRegression(author, { ...draft, decision: "follow_up" }), /review changed/);
  reviewChatRegression(author, { ...draft, decision: "follow_up", previousReviewId: accepted[0].id });
  assert.deepEqual(chatRegressionReviews(author, runId).map(({ decision }) => decision), ["follow_up", "accepted"]);
  assert.deepEqual(chatRegressionReviews(outsider, runId), []);
  assert.equal(listChatRegressionRuns(author, 2).rows.find(({ id }) => id === runId)?.decision, "follow_up");
  assert.equal(listChatRegressionRuns(author, 2).rows.find(({ id }) => id === runIds[1])?.decision, null);
});

test("regression baselines prefer the latest accepted earlier run and reflect review revisions", () => {
  const password = "Synthetic password only 123";
  createAccount({ email: "baseline@fixture.invalid", name: "Baseline reviewer", role: "employee", password });
  createAccount({ email: "baseline-other@fixture.invalid", name: "Other reviewer", role: "function_owner", password });
  const caller = accountByEmail("baseline@fixture.invalid")!;
  const outsider = accountByEmail("baseline-other@fixture.invalid")!;
  const [accepted, newerAccepted, unreviewed, differentSet, otherAccount, current, later] = Array.from({ length: 7 }, () => randomUUID());
  const insert = db().prepare(`INSERT INTO ai_chat_benchmarks
    (id, actor_id, model, prompt_version, suite_version, guidance, started_at, completed_at, results_json)
    VALUES (?, ?, 'sample-model', 'chat-v4', ?, 'accuracy', ?, ?, '[]')`);
  for (const [index, id] of [accepted, newerAccepted, unreviewed, differentSet, otherAccount, current, later].entries()) {
    const at = new Date(index * 1_000).toISOString();
    const suite = id === differentSet ? "chat-regression-v1:dataset-b" : "chat-regression-v1:dataset-a";
    insert.run(id, id === otherAccount ? outsider.id : caller.id, suite, at, at);
    if (id !== unreviewed && id !== current) {
      reviewChatRegression(id === otherAccount ? outsider : caller, { runId: id, decision: "accepted", previousReviewId: "" });
    }
  }
  const viewed = getChatRegression(caller, current)!;
  assert.equal(previousComparableRegression(caller, viewed)?.id, newerAccepted);
  assert.equal(previousComparableRegression(caller, viewed)?.reviewDecision, "accepted");
  for (const [runId, next] of [[newerAccepted, accepted], [accepted, unreviewed]]) {
    reviewChatRegression(caller, { runId, decision: "follow_up", previousReviewId: chatRegressionReviews(caller, runId)[0].id });
    assert.equal(previousComparableRegression(caller, viewed)?.id, next);
  }
  assert.equal(previousComparableRegression(caller, viewed)?.reviewDecision, null);
  assert.equal(previousComparableRegression(outsider, viewed), null);
});

test("guided comparisons distinguish failures, recoveries and unavailable results", () => {
  const outcome = (name: string, guided: ChatBenchmarkCaseResult["guided"], standard: ChatBenchmarkCaseResult["standard"] = "passed",
    caseId?: string): ChatBenchmarkCaseResult => ({
    name, expectation: "Synthetic check", standard, guided,
    group: { label: "Fixture", version: "fixture-v1", caseId },
  });
  const baseline = [
    outcome("New failure", "passed"), outcome("Recovered", "contract_failed"), outcome("Still failing", "scenario_failed"),
    outcome("Missing baseline", "unavailable"), outcome("Missing current", "passed"), outcome("Same title", "passed", "passed", "different-id"),
  ];
  const current = [
    outcome("New failure", "scenario_failed"), outcome("Recovered", "passed", "scenario_failed"), outcome("Still failing", "contract_failed"),
    outcome("Missing baseline", "passed"), outcome("Missing current", "unavailable"), outcome("Same title", "scenario_failed", "passed", "current-id"),
  ];
  assert.deepEqual(compareRegressionCases(current, baseline).map(({ change, needsAttention }) => [change, needsAttention]), [
    ["regressed", true], ["recovered", true], ["still_failing", true],
    ["unavailable", false], ["unavailable", true], ["unavailable", true],
  ]);
  assert(compareRegressionCases(current).every(({ change }) => change === null));
});
