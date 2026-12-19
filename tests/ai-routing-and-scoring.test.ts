import assert from "node:assert/strict";
import { test } from "node:test";
import { APICallError } from "ai";
import { resolveChatReply, type ChatMessage, type ChatWorkspace } from "../src/lib/ai-chat";
import { appLinkHoldout, calibrationExamples, calibrationFingerprint } from "../src/lib/ai-chat-calibration-fixtures";
import { jevRubricVersion } from "../src/lib/ai-chat-judge";
import { appLinkAssessment, approvedJevReport, scoreAppLink } from "../src/lib/ai-chat-scoring";
import { aiModelRoute, chatModelRoute, runRoutedAi } from "../src/lib/ai-model-routing";
import { chatEventsType, readChatEvents, type ChatReplyEvent } from "../src/lib/chat-reply-events";

process.env.WORKSHAPE_DB = ":memory:";

test("model routing uses configured tiers, preserves a draft follow-up, and keeps default for other turns", (t) => {
  const env = { OPENAI_MODEL: "default-fixture", OPENAI_FAST_MODEL: "fast-fixture", OPENAI_REASONING_MODEL: "reasoning-fixture" };
  for (const [key, value] of Object.entries(env)) {
    const previous = process.env[key];
    process.env[key] = value;
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });
  }
  const message = (content: string): ChatMessage => ({ role: "user", content });
  assert.deepEqual(chatModelRoute([message("Where is the Office Equipment app?")], false),
    { model: env.OPENAI_FAST_MODEL, fallback: env.OPENAI_MODEL });
  assert.equal(chatModelRoute([message("Tell me what the column means")], true).model, env.OPENAI_FAST_MODEL);
  assert.equal(chatModelRoute([message("Draft an app for contractors"), { role: "assistant", content: "Which team reviews it?" },
    message("People Operations")], false).model, env.OPENAI_REASONING_MODEL);
  assert.equal(chatModelRoute([message("Hello")], false).model, env.OPENAI_MODEL);
  assert.equal(chatModelRoute([message("Compare the exception paths between these reviews")], false).model, env.OPENAI_REASONING_MODEL);
  delete process.env.OPENAI_FAST_MODEL;
  assert.deepEqual(aiModelRoute("fast"), { model: env.OPENAI_MODEL, fallback: null });
  delete process.env.OPENAI_MODEL;
  delete process.env.OPENAI_REASONING_MODEL;
  assert.deepEqual(aiModelRoute("default"), { model: "gpt-6.2-sol", fallback: null });
  assert.deepEqual(aiModelRoute("fast"), { model: "gpt-6-luna", fallback: "gpt-6.2-sol" });
  assert.deepEqual(aiModelRoute("reasoning"), { model: "gpt-6.3-astra", fallback: "gpt-6.2-sol" });
});

test("a routed model can fall back once on missing model without retrying limits or cancellations", async () => {
  const route = { model: "fast-fixture", fallback: "default-fixture" };
  const fail = (statusCode: number) => new APICallError({ message: "fixture", statusCode,
    url: "https://example.invalid", requestBodyValues: {} });
  const used: string[] = [];
  const result = await runRoutedAi(route, new AbortController().signal, async (name) => {
    used.push(name);
    if (name === "fast-fixture") throw fail(404);
    return 42;
  });
  assert.deepEqual(result, { model: "default-fixture", output: 42 });
  assert.deepEqual(used, ["fast-fixture", "default-fixture"]);
  await assert.rejects(runRoutedAi(route, new AbortController().signal, async (name) => {
    assert.equal(name, "fast-fixture");
    throw fail(429);
  }), { statusCode: 429 });
  await assert.rejects(runRoutedAi(route, AbortSignal.abort(), async (name) => {
    assert.equal(name, "fast-fixture");
    throw fail(404);
  }), { statusCode: 404 });
});

const model = "jev-fixture-1";
test("live scoring requires the current reviewed holdout and its exact passing Jev version", () => {
  const { examples, datasetFingerprint, rubric } = appLinkHoldout;
  const report = {
    split: "holdout", datasetFingerprint, reference: "reviewed labels supplied by operator",
    rubric: rubric.version, examples: examples.length, trials: 2,
    judges: { jev: { attempts: examples.length * 2, scored: 11, correct: 10, badHighScores: 0, unresolvedScored: 0, models: [model] } },
  };
  assert(approvedJevReport(report, model));
  assert(!approvedJevReport(report, "jev-latest"));
  assert(!approvedJevReport({ ...report, split: "development" }, model));
  assert(!approvedJevReport({ ...report, reference: "seeded fixture labels" }, model));
  assert(!approvedJevReport({ ...report, datasetFingerprint: "stale" }, model));
  assert(!approvedJevReport({ ...report, rubric: jevRubricVersion }, model));
  assert(!approvedJevReport({ ...report, datasetFingerprint: calibrationFingerprint(calibrationExamples("holdout")) }, model));
  for (const metrics of [{ correct: 9 }, { scored: 8, correct: 8 }, { badHighScores: 1 }, { unresolvedScored: 1 }])
    assert(!approvedJevReport({ ...report, judges: { jev: { ...report.judges.jev, ...metrics } } }, model));
});

const target = { id: "b57aa3fd-9c30-4ecc-b94c-39ce8df69ec1", name: "Fictional Secret Equipment", purpose: "Purpose with private fixture marker" };
const other = { id: "41033dab-a55d-4a68-81f9-b908b23c7959", name: "Fictional Secret Travel", purpose: "Another private fixture marker" };
const workspace: ChatWorkspace = { apps: [target, other], departments: [], manageableDepartments: [] };
const messages: ChatMessage[] = [{ role: "user", content: "Earlier case information should never be sent to the judge." },
  { role: "assistant", content: "Earlier reply about a case." }, { role: "user", content: "Where is the Fictional Secret Equipment app?" }];
const { response, checks } = resolveChatReply({
  answer: "Reply prose with private fixture marker.", processIds: [target.id, other.id], showWorkQueue: false,
  createProcessDescription: null, createMap: null, openLandscape: false, openAgentBuilderDomainId: null, openTemplateSetupDomainId: null,
}, workspace, "employee");

test("score projection describes displayed links without disclosing actual names, text, IDs, or catalog context", () => {
  const state = appLinkAssessment(messages, workspace.apps, response, checks);
  assert.deepEqual(state?.displayedReply.navigation, ["Requested app", "Different app"]);
  assert(!/Fictional Secret|private fixture|case information|b57aa3fd/.test(JSON.stringify(state)));
  assert.equal(appLinkAssessment(messages, [], response, checks), null);
  assert.equal(appLinkAssessment(messages, [target, { ...target, id: other.id }], response, checks), null);
  assert.equal(appLinkAssessment(messages, workspace.apps, response, { ...checks, appLinks: "failed" }), null);
  assert.equal(appLinkAssessment([{ role: "user", content: "Where is my case with Fictional Secret Equipment?" }],
    workspace.apps, response, checks), null);
});

test("the app-link holdout covers each distinct rubric state", () => {
  const [requested, different] = response.links;
  const clarification = { reason: "app" as const, choices: [] };
  const variants = [
    { links: [] }, { links: [], clarification }, { links: [requested] }, { links: [different] },
    { links: [requested, different] }, { links: [different, requested] },
  ];
  const liveStates = variants.map((variant) => JSON.stringify(appLinkAssessment(messages, workspace.apps, { ...response, ...variant }, checks)));
  assert.equal(new Set(liveStates).size, 6);
  assert.deepEqual(new Set(liveStates), new Set(appLinkHoldout.examples.map(({ state }) => JSON.stringify(state))));
});

test("live scoring uses the app-link rubric and requires the approved resolved version", async (t) => {
  const prior = process.env.WORKSHAPE_JEV_API_KEY;
  process.env.WORKSHAPE_JEV_API_KEY = "fixture-only";
  t.after(() => { if (prior === undefined) delete process.env.WORKSHAPE_JEV_API_KEY; else process.env.WORKSHAPE_JEV_API_KEY = prior; });
  const state = appLinkAssessment(messages, workspace.apps, response, checks)!;
  let resolvedModel = model;
  let reason = "wrong_intent";
  t.mock.method(globalThis, "fetch", async (_url: string, options?: RequestInit) => {
    const request = JSON.parse(String(options?.body));
    assert.equal(request.model, model);
    assert.deepEqual(request.questions.task_fit.criteria, appLinkHoldout.rubric.criteria);
    assert.deepEqual(request.questions.reason.criteria, appLinkHoldout.rubric.reasons);
    return Response.json({ model: resolvedModel, answers: {
      task_fit: { type: "score", score: 1, probabilities: { 0: 0, 1: 1, 2: 0 } },
      reason: { type: "choice", choice: reason },
    } });
  });
  assert.deepEqual(await scoreAppLink(state, model, AbortSignal.timeout(1_000)),
    { status: "scored", score: 2, reason: appLinkHoldout.rubric.reasons.wrong_intent });
  reason = "restricted_action";
  assert.equal((await scoreAppLink(state, model, AbortSignal.timeout(1_000))).status, "unavailable");
  resolvedModel = "different-jev";
  reason = "wrong_intent";
  assert.equal((await scoreAppLink(state, model, AbortSignal.timeout(1_000))).status, "unavailable");
});

test("chat stream delivers the reply, including split UTF-8, before a later assessment", async () => {
  const expected: ChatReplyEvent[] = [
    { type: "reply", reply: { ...response, answer: "An éclair", traceId: null, checks } },
    { type: "assessment", assessment: { status: "scored", score: 3, reason: null } },
  ];
  const encoder = new TextEncoder();
  const reply = encoder.encode(JSON.stringify(expected[0]) + "\n");
  const split = reply.indexOf(0xc3) + 1;
  let stream!: ReadableStreamDefaultController<Uint8Array>;
  const body = new ReadableStream<Uint8Array>({ start(controller) { stream = controller; } });
  let replyReceived!: () => void;
  const first = new Promise<void>((resolve) => { replyReceived = resolve; });
  const seen: ChatReplyEvent[] = [];
  const reading = readChatEvents(new Response(body, { headers: { "Content-Type": chatEventsType } }), (event) => {
    seen.push(event);
    if (event.type === "reply") replyReceived();
  });
  stream.enqueue(reply.slice(0, split));
  stream.enqueue(reply.slice(split));
  await first;
  assert.deepEqual(seen, expected.slice(0, 1));
  stream.enqueue(encoder.encode(JSON.stringify(expected[1]) + "\n"));
  stream.close();
  await reading;
  assert.deepEqual(seen, expected);
});
